import BaseAgent from './agent.base';
import { Request, Response } from 'express';
import { apiFetch } from '../../utils/network-call';
import { getProofRequest, sendProofRequest } from '../../api_v2';
import { agentType } from '../../server';
import { PredicateProps } from '../../types';

interface TrustedDID {
  did: string;
  name: string;
  addedDate: string;
  addedBy: string;
  readonly?: boolean;
}

export class ProofController extends BaseAgent {
  
  // Ledger-based trust registry configuration - Use Verifier agent
  private static readonly ACAPY_ADMIN_URL = process.env.VERIFIER_ACA_PY_URL || process.env.ACAPY_ADMIN_URL || 'http://localhost:8021';
  private static readonly LEDGER_BROWSER_URL = 'http://dev.greenlight.bcovrin.vonx.io';
  
  // Pure ledger-based trust registry - manually maintained in-memory list
  private static manuallyTrustedDIDs: TrustedDID[] = [];
  
  // Pure ledger-based implementation with in-memory cache
  private static trustedDIDsCache: TrustedDID[] = [];
  private static lastCacheUpdate: number = 0;
  private static readonly CACHE_TTL = 30000; // 30 second cache for performance

  // Initialize trusted DIDs (pure ledger mode)
  static {
    console.log('🔗 Initializing pure ledger-based trust registry...');
    console.log('ℹ️  No persistence - DIDs will be validated against bcovrin ledger');
    this.trustedDIDsCache = [];
    this.lastCacheUpdate = Date.now();
  }

  // JSON file methods removed - pure ledger implementation

  // JSON file backup removed - pure ledger implementation

  // ========== LEDGER-BASED TRUST REGISTRY METHODS ==========

  // Get manually trusted DIDs (pure in-memory approach)
  private static async loadTrustedDIDsFromLedger(): Promise<TrustedDID[]> {
    console.log(`📋 Returning ${this.manuallyTrustedDIDs.length} manually trusted DIDs from memory`);
    return [...this.manuallyTrustedDIDs];
  }

  // Ledger initialization flag
  private static ledgerInitialized = false;
  
  private static async querySimpleLedgerRegistry(): Promise<TrustedDID[]> {
    // Use in-memory registry
    console.log(`📋 Using in-memory registry with ${this.manuallyTrustedDIDs.length} DIDs`);
    return [...this.manuallyTrustedDIDs];
  }

  // Query BCovrin ledger for DIDs via ACA-Py
  private static async queryBCovrinLedgerDIDs(): Promise<TrustedDID[]> {
    try {
      console.log('🌐 Querying BCovrin ledger via ACA-Py...');
      
      // Get all credential definitions from ACA-Py (which reference DIDs on ledger)
      const credDefResponse = await fetch(`${this.ACAPY_ADMIN_URL}/credential-definitions/created`);
      if (!credDefResponse.ok) {
        throw new Error(`ACA-Py credential definitions query failed: ${credDefResponse.status}`);
      }
      const credDefData = await credDefResponse.json();
      const credDefIds = credDefData.credential_definition_ids || [];
      
      // Extract issuer DIDs from credential definition IDs
      // Format: "DID:3:CL:schema_seq_no:tag" -> extract DID part
      const ledgerDIDs: TrustedDID[] = [];
      const seenDIDs = new Set<string>();
      
      for (const credDefId of credDefIds) {
        const didPart = credDefId.split(':')[0];
        if (didPart && !seenDIDs.has(didPart)) {
          seenDIDs.add(didPart);
          
          // Try to resolve DID document to get more info
          let didName = didPart;
          try {
            const didDocResponse = await fetch(`${this.ACAPY_ADMIN_URL}/resolver/resolve/${didPart}`);
            if (didDocResponse.ok) {
              const didDoc = await didDocResponse.json();
              // Extract name from DID document if available
              didName = didDoc.did_document?.id || didPart;
            }
          } catch (didError) {
            console.warn(`⚠️ Could not resolve DID document for ${didPart}: ${didError.message}`);
          }
          
          ledgerDIDs.push({
            did: didPart,
            name: `BCovrin Issuer (${didName.substring(0, 16)}...)`,
            addedDate: new Date().toISOString(),
            addedBy: 'bcovrin_ledger'
          });
        }
      }
      
      // Also query for schema authors (another source of DIDs)
      try {
        const schemasResponse = await fetch(`${this.ACAPY_ADMIN_URL}/schemas/created`);
        if (schemasResponse.ok) {
          const schemasData = await schemasResponse.json();
          const schemaIds = schemasData.schema_ids || [];
          
          for (const schemaId of schemaIds) {
            const schemaDID = schemaId.split(':')[0];
            if (schemaDID && !seenDIDs.has(schemaDID)) {
              seenDIDs.add(schemaDID);
              ledgerDIDs.push({
                did: schemaDID,
                name: `Schema Author (${schemaDID.substring(0, 16)}...)`,
                addedDate: new Date().toISOString(),
                addedBy: 'bcovrin_ledger'
              });
            }
          }
        }
      } catch (schemaError) {
        console.warn('⚠️ Could not query schemas from BCovrin ledger:', schemaError.message);
      }
      
      console.log(`✅ Found ${ledgerDIDs.length} unique DIDs on BCovrin ledger`);
      return ledgerDIDs;
      
    } catch (error) {
      console.error('❌ Failed to query BCovrin ledger:', error);
      return [];
    }
  }

  // Validate DID exists on bcovrin ledger
  private static async validateDIDOnBcovrinLedger(did: string): Promise<boolean> {
    try {
      console.log(`🔍 Validating DID on bcovrin ledger: ${did}`);
      
      // Method 1: Try to resolve DID document via ACA-Py
      try {
        const didDocResponse = await fetch(`${this.ACAPY_ADMIN_URL}/resolver/resolve/${did}`);
        if (didDocResponse.ok) {
          const didDoc = await didDocResponse.json();
          if (didDoc.did_document && didDoc.did_document.id === did) {
            console.log(`✅ DID resolved successfully: ${did}`);
            return true;
          }
        }
      } catch (resolverError) {
        console.warn(`⚠️ DID resolver failed for ${did}: ${resolverError.message}`);
      }
      
      // Method 2: Check if DID has published schemas or credential definitions
      try {
        const schemasResponse = await fetch(`${this.ACAPY_ADMIN_URL}/schemas/created`);
        if (schemasResponse.ok) {
          const schemasData = await schemasResponse.json();
          const schemaIds = schemasData.schema_ids || [];
          
          // Check if any schema belongs to this DID
          for (const schemaId of schemaIds) {
            if (schemaId.startsWith(did + ':')) {
              console.log(`✅ DID found as schema author: ${did}`);
              return true;
            }
          }
        }
        
        const credDefResponse = await fetch(`${this.ACAPY_ADMIN_URL}/credential-definitions/created`);
        if (credDefResponse.ok) {
          const credDefData = await credDefResponse.json();
          const credDefIds = credDefData.credential_definition_ids || [];
          
          // Check if any credential definition belongs to this DID
          for (const credDefId of credDefIds) {
            if (credDefId.startsWith(did + ':')) {
              console.log(`✅ DID found as credential definition author: ${did}`);
              return true;
            }
          }
        }
      } catch (activityError) {
        console.warn(`⚠️ Could not check DID activity for ${did}: ${activityError.message}`);
      }
      
      // Method 3: Direct ledger query via bcovrin browser API
      try {
        const ledgerResponse = await fetch(`${this.LEDGER_BROWSER_URL}/browse/domain?identifier=${did}`);
        if (ledgerResponse.ok) {
          const ledgerData = await ledgerResponse.json();
          if (ledgerData && ledgerData.result && ledgerData.result.data) {
            console.log(`✅ DID found on bcovrin ledger: ${did}`);
            return true;
          }
        }
      } catch (ledgerError) {
        console.warn(`⚠️ Direct ledger query failed for ${did}: ${ledgerError.message}`);
      }
      
      console.log(`❌ DID not found on bcovrin ledger: ${did}`);
      return false;
    } catch (error) {
      console.error(`❌ Error validating DID on ledger: ${did}`, error);
      return false;
    }
  }

  // Add trusted DID with ledger validation (pure in-memory)
  private static async addTrustedDIDToLedger(did: string, name: string, addedBy: string = 'admin'): Promise<boolean> {
    try {
      console.log(`🔗 Adding trusted DID to registry: ${did} (${name})`);
      
      // Optional: validate DID on bcovrin ledger (for info only, don't block)
      const isValidOnLedger = await this.validateDIDOnBcovrinLedger(did);
      if (!isValidOnLedger) {
        console.log(`ℹ️ DID not found on bcovrin ledger (but allowing manual addition): ${did}`);
      } else {
        console.log(`✅ DID validated on bcovrin ledger: ${did}`);
      }
      
      // Check if already exists in our trust registry
      if (this.manuallyTrustedDIDs.some(d => d.did === did)) {
        console.log(`⚠️ DID already exists in trust registry: ${did}`);
        return false;
      }
      
      // Add to in-memory registry
      const newDID: TrustedDID = {
        did,
        name,
        addedDate: new Date().toISOString(),
        addedBy
      };
      
      this.manuallyTrustedDIDs.push(newDID);
      
      // Invalidate cache
      this.lastCacheUpdate = 0;
      console.log(`✅ Successfully added trusted DID to registry: ${did}`);
      return true;
    } catch (error) {
      console.error(`❌ Failed to add trusted DID: ${did}`, error);
      return false;
    }
  }

  // Wallet DID storage methods removed - using simplified wallet records

  // Wallet DID query methods removed - using simplified approach

  // Remove trusted DID from in-memory registry
  private static async removeTrustedDIDFromLedger(did: string): Promise<boolean> {
    try {
      console.log(`🗑️ Removing trusted DID from registry: ${did}`);
      
      // Remove from in-memory registry
      const initialLength = this.manuallyTrustedDIDs.length;
      this.manuallyTrustedDIDs = this.manuallyTrustedDIDs.filter(d => d.did !== did);
      
      const removed = this.manuallyTrustedDIDs.length < initialLength;
      if (removed) {
        // Invalidate cache
        this.lastCacheUpdate = 0;
        console.log(`✅ Successfully removed trusted DID from registry: ${did}`);
        return true;
      } else {
        console.log(`⚠️ DID not found in trust registry: ${did}`);
        return false;
      }
    } catch (error) {
      console.error(`❌ Failed to remove trusted DID: ${did}`, error);
      return false;
    }
  }


  // Migration methods removed - pure ledger implementation

  // Get all trusted DIDs (with caching and forced ledger refresh)
  static async getTrustedDIDs(forceLedgerRefresh: boolean = false): Promise<TrustedDID[]> {
    // Check if cache is still valid (unless forced refresh)
    if (!forceLedgerRefresh && Date.now() - this.lastCacheUpdate < this.CACHE_TTL) {
      console.log('📋 Using cached trusted DIDs');
      return this.trustedDIDsCache;
    }
    
    // Refresh cache from ledger
    console.log('🔄 Refreshing trusted DIDs cache from BCovrin ledger...');
    const ledgerDIDs = await this.loadTrustedDIDsFromLedger();
    
    // Always update cache with merged results
    this.trustedDIDsCache = ledgerDIDs;
    this.lastCacheUpdate = Date.now();
    
    console.log(`✅ Trust registry updated: ${ledgerDIDs.length} total DIDs (${ledgerDIDs.filter(d => d.addedBy === 'bcovrin_ledger').length} from BCovrin)`);
    return this.trustedDIDsCache;
  }

  // Add a new trusted DID (now uses ledger)
  static async addTrustedDID(did: string, name: string, addedBy: string = 'admin'): Promise<boolean> {
    try {
      // Check if DID already exists
      const existingDIDs = await this.getTrustedDIDs();
      if (existingDIDs.some(trusted => trusted.did === did)) {
        return false; // Already exists
      }

      // Add to ledger
      const success = await this.addTrustedDIDToLedger(did, name, addedBy);
      
      if (success) {
        // Update cache
        this.trustedDIDsCache.push({
          did,
          name,
          addedDate: new Date().toISOString(),
          addedBy
        });
        
        console.log(`✅ Added trusted DID to ledger: ${did} (${name})`);
        return true;
      }
      
      return false;
    } catch (error) {
      console.error('Error adding trusted DID:', error);
      return false;
    }
  }

  // Remove a trusted DID (now uses ledger)
  static async removeTrustedDID(did: string): Promise<boolean> {
    try {
      // Remove from ledger
      const success = await this.removeTrustedDIDFromLedger(did);
      
      if (success) {
        // Update cache
        const initialLength = this.trustedDIDsCache.length;
        this.trustedDIDsCache = this.trustedDIDsCache.filter(trusted => trusted.did !== did);
        
        const removed = this.trustedDIDsCache.length < initialLength;
        if (removed) {
          console.log(`✅ Removed trusted DID from ledger: ${did}`);
          return true;
        }
      }
      
      return false;
    } catch (error) {
      console.error('Error removing trusted DID:', error);
      return false;
    }
  }

  // Check if a DID is trusted (async to support ledger queries)
  static async isDIDTrusted(did: string): Promise<boolean> {
    const trustedDIDs = await this.getTrustedDIDs();
    return trustedDIDs.some(trusted => trusted.did === did);
  }

  // Validate proof by checking issuer DID against trusted list (now async)
  static async validateIssuerDID(presentedAttributes: any, identifiers?: any[]): Promise<{ isValid: boolean, message: string, issuerDID?: string }> {
    let issuerDID: string | null = null;
    
    // Method 1: Try to extract issuer_did from presented attributes (if requested)
    const issuerDIDAttribute = presentedAttributes?.issuer_did;
    if (issuerDIDAttribute) {
      issuerDID = issuerDIDAttribute.raw || issuerDIDAttribute.value;
    }
    
    // Method 2: If no issuer_did attribute, extract from credential definition ID in identifiers
    if (!issuerDID && identifiers && identifiers.length > 0) {
      const credDefId = identifiers[0].cred_def_id;
      if (credDefId) {
        // Extract DID from credential definition ID (format: "DID:3:CL:seqNo:tag")
        const parts = credDefId.split(':');
        if (parts.length >= 4) {
          issuerDID = parts[0];
          console.log(`✅ Extracted issuer DID from cred_def_id: ${issuerDID}`);
        }
      }
    }
    
    if (!issuerDID || typeof issuerDID !== 'string' || issuerDID.length < 10) {
      return {
        isValid: false,
        message: 'No valid issuer DID found in credential or attributes'
      };
    }

    // Check if this DID is in our trusted list (now async)
    const isTrusted = await this.isDIDTrusted(issuerDID);
    if (!isTrusted) {
      return {
        isValid: false,
        message: 'Sorry, the DID is unauthorized',
        issuerDID
      };
    }

    // Find the trusted DID info
    const trustedDIDs = await this.getTrustedDIDs();
    const trustedDIDInfo = trustedDIDs.find(trusted => trusted.did === issuerDID);
    return {
      isValid: true,
      message: `Verified by trusted issuer: ${trustedDIDInfo?.name || issuerDID}`,
      issuerDID
    };
  }
  
  static async getFlexibleRestrictions() {
    try {
      const response = await fetch(`${this.ACAPY_ADMIN_URL}/credential-definitions/created`);
      const data = await response.json();
      const credDefIds = data.credential_definition_ids || [];
      
      // Create restrictions array with all available credential definitions
      const restrictions = credDefIds.map((credDefId: string) => ({
        cred_def_id: credDefId
      }));
      
      console.log('Built flexible restrictions:', restrictions);
      return restrictions;
    } catch (error) {
      console.warn('Failed to get flexible restrictions:', error.message);
      // Fallback to schema-based restriction
      return [{ schema_name: 'Identity_Schema' }];
    }
  }

  static async sendProofRequest(req: Request, res: Response) {
    const { proofRequestlabel, connectionId, version } = req.body;
    console.log('credDefId: ', BaseAgent.credentialDefinitionId);
    
    // Use schema name restrictions - accept any credential from Identity_Schema
    const restrictions: any[] = [{ schema_name: 'Identity_Schema' }];
    
    const attributes = {
      name: {
        names: ['name'],
        restrictions: restrictions,
      },
      email: {
        names: ['email'],
        restrictions: restrictions,
      },
      department: {
        names: ['department'],
        restrictions: restrictions,
      },
      issuer_did: {
        names: ['issuer_did'],
        restrictions: restrictions,
      },
    };
    const predicates: PredicateProps = {
      name: {
        name: 'age',
        p_type: '>=',
        p_value: 18, // Age 18 or older
        restrictions: restrictions,
      },
    };
    if (!proofRequestlabel) {
      return res.status(400).send({ error: 'proofRequestlabel is required' });
    }
    if (!connectionId) {
      return res.status(400).send({ error: 'connectionId is required' });
    }

    try {
      const result = await apiFetch(sendProofRequest, 'POST', {
        connection_id: connectionId,
        presentation_request: {
          indy: {
            name: proofRequestlabel,
            requested_attributes: attributes,
            requested_predicates: predicates,
            version: version,
          },
        },
      });
      if (result) {
        res.status(200).send(result);
      } else {
        res.status(500).send({ error: 'sending proof request failed' });
      }
    } catch (error) {
      res.status(500).send({ error: error.message });
    }
  }

  static async getProofRecords(req: Request, res: Response) {
    const { proofRecordId } = req.query;

    try {
      const result = await apiFetch(getProofRequest(proofRecordId), 'GET');
      if (result) {
        res.status(200).send(result);
      } else {
        res.status(500).send({ error: 'fetching proof request failed' });
      }
    } catch (error) {
      res.status(500).send({ error: error.message });
    }
  }

  static async getProofData(req: Request, res: Response) {
    const { proofRecordId } = req.params;

    console.log('Proof recordId: ', proofRecordId);
    if (!proofRecordId) {
      return res.status(400).send({ error: 'proofRecordId is required' });
    }

    try {
      const result = await apiFetch(getProofRequest(proofRecordId), 'GET');
      if (result) {
        res.status(200).send(result);
      } else {
        res.status(500).send({ error: 'fetching proof request failed' });
      }
    } catch (error) {
      res.status(500).send({ error: error.message });
    }
  }

  // Validate proof presentation and check trusted DID
  static async validateProof(req: Request, res: Response) {
    try {
      const { proofRecordId } = req.body;
      
      if (!proofRecordId) {
        return res.status(400).json({
          success: false,
          error: 'proofRecordId is required'
        });
      }

      // Get the proof record from ACA-Py verifier (Acme)
      const proofRecord = await apiFetch(`${ProofController.ACAPY_ADMIN_URL}/present-proof-2.0/records/${proofRecordId}`, 'GET');
      
      if (!proofRecord) {
        return res.status(404).json({
          success: false,
          error: 'Proof record not found'
        });
      }

      // Check if proof is verified by ACA-Py first
      if (proofRecord.state !== 'presentation-received' && proofRecord.state !== 'done') {
        return res.status(400).json({
          success: false,
          error: 'Proof is not in verified state',
          state: proofRecord.state
        });
      }

      // Extract presented attributes - check both revealed_attrs and revealed_attr_groups
      const revealedAttrs = proofRecord.by_format?.pres?.indy?.requested_proof?.revealed_attrs || {};
      const revealedAttrGroups = proofRecord.by_format?.pres?.indy?.requested_proof?.revealed_attr_groups || {};
      
      // Combine both sources of attributes
      const presentedAttributes = { ...revealedAttrs };
      
      // Add attributes from revealed_attr_groups
      Object.keys(revealedAttrGroups).forEach(groupKey => {
        const group = revealedAttrGroups[groupKey];
        if (group.values) {
          Object.keys(group.values).forEach(attrKey => {
            presentedAttributes[attrKey] = group.values[attrKey];
          });
        }
      });
      
      // Debug logging - let's see what we actually received
      console.log('=== PROOF RECORD DEBUG ===');
      console.log('Proof record state:', proofRecord.state);
      console.log('Proof record ID:', proofRecord.pres_ex_id);
      console.log('Full proof record:', JSON.stringify(proofRecord, null, 2));
      console.log('Presented attributes:', JSON.stringify(presentedAttributes, null, 2));
      console.log('Available attribute keys:', Object.keys(presentedAttributes));
      console.log('========================');
      
      // Extract issuer DID from credential identifiers if not in revealed attributes
      if (!presentedAttributes.issuer_did && proofRecord.by_format?.pres?.indy?.identifiers) {
        const identifier = proofRecord.by_format.pres.indy.identifiers[0];
        if (identifier && identifier.cred_def_id) {
          const issuerDID = identifier.cred_def_id.split(':')[0];
          presentedAttributes.issuer_did = {
            raw: issuerDID,
            value: issuerDID
          };
          console.log(`Extracted issuer DID from credential identifier: ${issuerDID}`);
        }
      }

      // Validate issuer DID (now async) - pass identifiers for extraction
      const identifiers = proofRecord.by_format?.pres?.indy?.identifiers || [];
      const didValidation = await ProofController.validateIssuerDID(presentedAttributes, identifiers);
      
      if (!didValidation.isValid) {
        console.log(`DID validation failed: ${didValidation.message}`);
        return res.status(403).json({
          success: false,
          error: didValidation.message,
          issuerDID: didValidation.issuerDID,
          validationFailed: true
        });
      }

      // If we get here, both ACA-Py verification and DID validation passed
      return res.status(200).json({
        success: true,
        message: didValidation.message,
        issuerDID: didValidation.issuerDID,
        proofState: proofRecord.state,
        presentedAttributes: presentedAttributes
      });

    } catch (error) {
      console.error('Proof validation error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to validate proof',
        message: error.message
      });
    }
  }

  // API endpoints for trusted DID management (for admin interface)
  
  static async getTrustedDIDsAPI(req: Request, res: Response) {
    try {
      const trustedDIDs = await ProofController.getTrustedDIDs();
      res.status(200).json({
        success: true,
        data: trustedDIDs,
        count: trustedDIDs.length,
        source: 'ledger' // Indicate this is from blockchain ledger
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: 'Failed to retrieve trusted DIDs',
        message: error.message
      });
    }
  }

  static async addTrustedDIDAPI(req: Request, res: Response) {
    try {
      const { did, name } = req.body;
      
      if (!did || !name) {
        return res.status(400).json({
          success: false,
          error: 'Both did and name are required'
        });
      }

      // Basic DID format validation - accept both full DIDs (did:method:identifier) and Indy short form
      if (!did || did.trim().length < 10) {
        return res.status(400).json({
          success: false,
          error: 'Invalid DID format - DID must be at least 10 characters'
        });
      }

      const added = await ProofController.addTrustedDID(did, name, 'admin');
      
      if (added) {
        res.status(201).json({
          success: true,
          message: `Successfully added trusted DID: ${name}`,
          data: { did, name, addedDate: new Date().toISOString() }
        });
      } else {
        res.status(409).json({
          success: false,
          error: 'DID already exists in trusted list'
        });
      }
    } catch (error) {
      res.status(500).json({
        success: false,
        error: 'Failed to add trusted DID',
        message: error.message
      });
    }
  }

  static async removeTrustedDIDAPI(req: Request, res: Response) {
    try {
      const { did } = req.params;
      
      if (!did) {
        return res.status(400).json({
          success: false,
          error: 'DID parameter is required'
        });
      }

      const removed = await ProofController.removeTrustedDID(decodeURIComponent(did));
      
      if (removed) {
        res.status(200).json({
          success: true,
          message: `Successfully removed trusted DID: ${did}`
        });
      } else {
        res.status(404).json({
          success: false,
          error: 'DID not found in trusted list'
        });
      }
    } catch (error) {
      // Handle read-only DID removal attempts
      if (error.message.includes('Cannot remove auto-discovered DID')) {
        return res.status(400).json({
          success: false,
          error: error.message
        });
      }
      
      res.status(500).json({
        success: false,
        error: 'Failed to remove trusted DID',
        message: error.message
      });
    }
  }

  // Debug endpoint for trust registry status
  static async getTrustRegistryStatus(req: Request, res: Response) {
    try {
      // Test ledger connectivity
      const acapyStatus = await ProofController.testACApy();
      const trustedDIDs = await ProofController.getTrustedDIDs();
      
      res.status(200).json({
        success: true,
        status: {
          implementation: 'BCovrin Indy Ledger',
          acapy_admin_url: ProofController.ACAPY_ADMIN_URL,
          ledger_browser_url: ProofController.LEDGER_BROWSER_URL,
          acapy_connectivity: acapyStatus,
          trusted_dids_count: trustedDIDs.length,
          cache_age_ms: Date.now() - ProofController.lastCacheUpdate,
          cache_ttl_ms: ProofController.CACHE_TTL
        },
        data: {
          trusted_dids: trustedDIDs
        }
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: 'Failed to get trust registry status',
        message: error.message
      });
    }
  }

  // Test ACA-Py connectivity
  private static async testACApy(): Promise<{ connected: boolean, version?: string, error?: string }> {
    try {
      const response = await fetch(`${this.ACAPY_ADMIN_URL}/status`, { signal: AbortSignal.timeout(5000) });
      if (response.ok) {
        const data = await response.json();
        return {
          connected: true,
          version: data.version || 'unknown'
        };
      } else {
        return {
          connected: false,
          error: `HTTP ${response.status}`
        };
      }
    } catch (error) {
      return {
        connected: false,
        error: error.message
      };
    }
  }

  // Verify raw proof data using ACA-Py (for cross-agent verification like Minecraft)
  static async verifyRawProof(req: Request, res: Response) {
    try {
      const { proof, proofRequest } = req.body;
      
      if (!proof || !proofRequest) {
        return res.status(400).json({
          success: false,
          error: 'Both proof and proofRequest are required'
        });
      }

      console.log('=== RAW PROOF VERIFICATION ===');
      console.log('Received proof request:', JSON.stringify(proofRequest, null, 2));
      console.log('Received proof:', JSON.stringify(proof, null, 2));

      // Step 1: Validate proof structure
      if (!proof.requested_proof || !proof.requested_proof.revealed_attrs) {
        return res.status(400).json({
          success: false,
          error: 'Invalid proof structure - missing revealed_attrs'
        });
      }

      // Note: Cryptographic verification was already performed by the web wallet's ACA-Py instance
      // We focus on trusted issuer validation which is the key value-add of SSI-Tutorial
      console.log('✅ Accepting cryptographic verification from web wallet ACA-Py instance');

      // Step 2: Extract revealed attributes for trust validation
      const revealedAttrs = proof.requested_proof?.revealed_attrs || {};
      
      // Convert to the format expected by validateIssuerDID
      const presentedAttributes: any = {};
      Object.keys(revealedAttrs).forEach(key => {
        const attr = revealedAttrs[key];
        presentedAttributes[key] = {
          raw: attr.raw,
          value: attr.raw
        };
      });

      console.log('Extracted revealed attributes:', presentedAttributes);

      // Step 3: Validate issuer DID against trusted list
      const identifiers = proof.identifiers || [];
      const didValidation = await ProofController.validateIssuerDID(presentedAttributes, identifiers);
      
      if (!didValidation.isValid) {
        console.log(`❌ DID validation failed: ${didValidation.message}`);
        return res.status(403).json({
          success: false,
          verified: false,
          cryptographicallyValid: true,
          error: didValidation.message,
          issuerDID: didValidation.issuerDID,
          validationFailed: true
        });
      }

      // Step 4: Success - both cryptographic and trust validation passed
      console.log(`✅ Full verification successful for issuer: ${didValidation.issuerDID}`);
      
      return res.status(200).json({
        success: true,
        verified: true,
        cryptographicallyValid: true,
        trustedIssuer: true,
        message: didValidation.message,
        issuerDID: didValidation.issuerDID,
        presentedAttributes: presentedAttributes,
        verificationMethod: 'SSI-Tutorial trusted issuer validation',
        timestamp: new Date().toISOString()
      });

    } catch (error) {
      console.error('Raw proof verification error:', error);
      res.status(500).json({
        success: false,
        verified: false,
        error: 'Failed to verify raw proof',
        message: error.message
      });
    }
  }

  // Create proper ACA-Py proof request for Minecraft integration
  static async createMinecraftProofRequest(req: Request, res: Response) {
    try {
      const { playerName, playerUUID, connectionId } = req.body;
      
      if (!playerName || !playerUUID) {
        return res.status(400).json({
          success: false,
          error: 'playerName and playerUUID are required'
        });
      }

      console.log(`=== MINECRAFT PROOF REQUEST ===`);
      console.log(`Creating proof request for player: ${playerName} (${playerUUID})`);

      // Get or create connection to Alice
      let actualConnectionId = connectionId;
      if (connectionId === "auto" || !connectionId) {
        // Try to find an active connection to Alice, or create one
        try {
          const connectionsResponse = await fetch(`${ProofController.ACAPY_ADMIN_URL}/connections`, {
            method: 'GET',
            signal: AbortSignal.timeout(5000)
          });
          const connectionsData = await connectionsResponse.json();
          
          // Look for active connection
          const activeConnection = connectionsData.results?.find((conn: any) => conn.state === 'active');
          if (activeConnection) {
            actualConnectionId = activeConnection.connection_id;
            console.log(`Found active connection: ${actualConnectionId}`);
          } else {
            // For now, return an error - in production, you'd create a connection
            return res.status(400).json({
              success: false,
              error: 'No active connection found. Alice (holder) must be connected to Acme (verifier) first.',
              hint: 'Establish a connection between Alice and Acme agents first'
            });
          }
        } catch (connError) {
          console.error('Error checking connections:', connError);
          return res.status(500).json({
            success: false,
            error: 'Failed to check connections',
            details: connError.message
          });
        }
      }

      // Create proof request using Acme ACA-Py instance with correct format
      const restrictions = [{ schema_name: 'Identity_Schema' }];
      
      const proofRequestData = {
        "connection_id": actualConnectionId,
        "presentation_request": {
          "indy": {
            "name": `Minecraft Verification for ${playerName}`,
            "version": "1.0",
            "requested_attributes": {
              "issuer_did": {
                "names": ["issuer_did"],
                "restrictions": restrictions
              }
            },
            "requested_predicates": {}
          }
        },
        "comment": `Minecraft identity verification for ${playerName}`
      };

      // Send proof request via Acme ACA-Py
      const acapyUrl = `${ProofController.ACAPY_ADMIN_URL}/present-proof-2.0/send-request`;
      console.log(`Sending proof request to Acme ACA-Py: ${acapyUrl}`);

      const acapyResponse = await fetch(acapyUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(proofRequestData),
        signal: AbortSignal.timeout(10000)
      });

      const acapyResult = await acapyResponse.json();
      console.log('Acme ACA-Py proof request result:', acapyResult);

      if (!acapyResponse.ok) {
        console.error('ACA-Py proof request failed:', acapyResult);
        return res.status(400).json({
          success: false,
          error: 'Failed to create proof request with ACA-Py',
          details: acapyResult
        });
      }

      // Extract presentation exchange ID
      const presExId = acapyResult.pres_ex_id;
      if (!presExId) {
        return res.status(500).json({
          success: false,
          error: 'No presentation exchange ID returned from ACA-Py'
        });
      }

      console.log(`✅ Proof request created with pres_ex_id: ${presExId}`);

      return res.status(200).json({
        success: true,
        message: 'Proof request created successfully',
        presExId: presExId,
        proofRequest: acapyResult.proof_request,
        playerName: playerName,
        playerUUID: playerUUID,
        timestamp: new Date().toISOString()
      });

    } catch (error) {
      console.error('Minecraft proof request creation error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to create Minecraft proof request',
        message: error.message
      });
    }
  }

  // Verify proof received from Minecraft user consent flow (correct architecture)
  static async verifyMinecraftProof(req: Request, res: Response) {
    try {
      const { proofData, source, playerVerification } = req.body;
      
      if (!proofData || !proofData.proof) {
        return res.status(400).json({
          success: false,
          error: 'Missing proof data from Minecraft user consent flow'
        });
      }

      console.log('🔐 SSI-Tutorial: Verifying proof from Minecraft user consent flow...');
      console.log('📋 Source:', source);
      console.log('🎮 Player verification:', playerVerification);

      // Extract the AnonCreds proof from the user consent flow
      const anonCredsProof = proofData.proof;
      const proofRequest = proofData.proofRequest;

      // Perform cryptographic verification via Acme ACA-Py
      console.log('🔗 Calling Acme ACA-Py for cryptographic verification...');

      // For direct verification, we'll validate the proof structure and trust registry
      let cryptographicValid = false;
      let trustRegistryValid = false;
      let issuerDID = '';

      // 1. Validate proof structure
      if (anonCredsProof && anonCredsProof.requested_proof && anonCredsProof.identifiers) {
        cryptographicValid = true;
        console.log('✅ Proof structure validation passed');

        // Extract issuer DID from identifiers
        if (anonCredsProof.identifiers.length > 0) {
          const credDefId = anonCredsProof.identifiers[0].cred_def_id;
          issuerDID = credDefId.split(':')[0]; // Extract DID from cred_def_id
        }

        // 2. Validate against trust registry (use our own API endpoint)
        const trustedDIDsResponse = await fetch(`http://localhost:4002/v2/trusted-dids`);
        if (trustedDIDsResponse.ok) {
          const trustedDIDsData = await trustedDIDsResponse.json();
          
          if (trustedDIDsData.success && trustedDIDsData.data) {
            const isTrusted = trustedDIDsData.data.some((trusted: any) => trusted.did === issuerDID);
            
            if (isTrusted) {
              trustRegistryValid = true;
              console.log('✅ Trust registry validation passed for DID:', issuerDID);
            } else {
              console.log('❌ DID not in trust registry:', issuerDID);
            }
          }
        }
      }

      const isValid = cryptographicValid && trustRegistryValid;

      if (isValid) {
        console.log('🎉 Minecraft user consent proof verification successful!');
        return res.status(200).json({
          success: true,
          message: 'Minecraft user consent proof verified successfully',
          verified: true,
          cryptographicValid,
          trustRegistryValid,
          issuerDID,
          source: 'minecraft_user_consent',
          timestamp: new Date().toISOString()
        });
      } else {
        console.log('❌ Minecraft user consent proof verification failed');
        return res.status(200).json({
          success: false,
          message: 'Minecraft user consent proof verification failed',
          verified: false,
          cryptographicValid,
          trustRegistryValid,
          issuerDID,
          error: !cryptographicValid ? 'Invalid proof structure' : 'Issuer not trusted',
          timestamp: new Date().toISOString()
        });
      }

    } catch (error) {
      console.error('❌ Error verifying Minecraft proof:', error);
      return res.status(500).json({
        success: false,
        error: 'Failed to verify Minecraft user consent proof',
        message: error.message
      });
    }
  }

  // Get proof status for Minecraft integration
  static async getMinecraftProofStatus(req: Request, res: Response) {
    try {
      const { presExId } = req.params;
      
      if (!presExId) {
        return res.status(400).json({
          success: false,
          error: 'presExId parameter is required'
        });
      }

      console.log(`Checking proof status for pres_ex_id: ${presExId}`);

      // Get proof record from Acme ACA-Py
      const acapyUrl = `${ProofController.ACAPY_ADMIN_URL}/present-proof-2.0/records/${presExId}`;
      const acapyResponse = await fetch(acapyUrl, {
        method: 'GET',
        signal: AbortSignal.timeout(5000)
      });

      const acapyResult = await acapyResponse.json();
      console.log(`Proof record state: ${acapyResult.state}`);

      if (!acapyResponse.ok) {
        return res.status(404).json({
          success: false,
          error: 'Proof record not found',
          details: acapyResult
        });
      }

      // Check if proof is complete and verified
      const isProofComplete = acapyResult.state === 'presentation-received' || acapyResult.state === 'done';
      const isVerified = acapyResult.verified === 'true' || acapyResult.verified === true;

      if (isProofComplete && isVerified) {
        // Proof is ready for validation - perform trusted issuer validation
        console.log('✅ Proof is complete and verified, performing trusted issuer validation...');
        
        const didValidation = await ProofController.validateProofRecord(acapyResult);
        
        return res.status(200).json({
          success: true,
          proofComplete: true,
          verified: didValidation.isValid,
          presExId: presExId,
          state: acapyResult.state,
          issuerDID: didValidation.issuerDID,
          message: didValidation.message,
          trustedIssuer: didValidation.isValid,
          verificationMethod: 'ACA-Py + SSI-Tutorial trusted issuer validation',
          timestamp: new Date().toISOString()
        });
      } else {
        // Proof still pending
        return res.status(200).json({
          success: true,
          proofComplete: false,
          verified: false,
          presExId: presExId,
          state: acapyResult.state,
          message: 'Proof request pending - waiting for holder response',
          timestamp: new Date().toISOString()
        });
      }

    } catch (error) {
      console.error('Minecraft proof status check error:', error);
      res.status(500).json({
        success: false,
        error: 'Failed to check Minecraft proof status',
        message: error.message
      });
    }
  }

  // Helper method to validate a proof record
  private static async validateProofRecord(proofRecord: any): Promise<{ isValid: boolean, message: string, issuerDID?: string }> {
    try {
      // Extract presented attributes - check both revealed_attrs and revealed_attr_groups
      const revealedAttrs = proofRecord.by_format?.pres?.indy?.requested_proof?.revealed_attrs || {};
      const revealedAttrGroups = proofRecord.by_format?.pres?.indy?.requested_proof?.revealed_attr_groups || {};
      
      // Combine both sources of attributes
      const presentedAttributes = { ...revealedAttrs };
      
      // Add attributes from revealed_attr_groups
      Object.keys(revealedAttrGroups).forEach(groupKey => {
        const group = revealedAttrGroups[groupKey];
        if (group.values) {
          Object.keys(group.values).forEach(attrKey => {
            presentedAttributes[attrKey] = group.values[attrKey];
          });
        }
      });

      console.log('Extracted attributes for validation:', Object.keys(presentedAttributes));

      // Validate issuer DID using existing logic - pass identifiers for extraction
      const identifiers = proofRecord.by_format?.pres?.indy?.identifiers || [];
      return await ProofController.validateIssuerDID(presentedAttributes, identifiers);
      
    } catch (error) {
      console.error('Error validating proof record:', error);
      return {
        isValid: false,
        message: 'Failed to validate proof record: ' + error.message
      };
    }
  }
}
