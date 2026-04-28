import BaseAgent from './agent.base';
import { Request, Response } from 'express';
import { apiFetch } from '../../utils/network-call';
import { getIssuedCredential, issueCredential, getWalletDidsPublic } from '../../api_v2';
import * as crypto from 'crypto';

export class CredentialController extends BaseAgent {
  
  // Helper function to get issuer DID
  static async getIssuerDID(): Promise<string> {
    try {
      console.log('🔍 Attempting to fetch issuer DID from ACA-Py...');
      const response = await apiFetch(getWalletDidsPublic(), 'GET');
      if (response && response.results && response.results.length > 0) {
        console.log('✅ Successfully retrieved issuer DID from ACA-Py:', response.results[0].did);
        return response.results[0].did;
      }
      console.log('⚠️  No DIDs found in ACA-Py response, using credential definition fallback');
      // Fallback: extract DID from credential definition ID
      if (BaseAgent.credentialDefinitionId) {
        const didPart = BaseAgent.credentialDefinitionId.split(':')[0];
        console.log('📄 Using DID from credential definition:', didPart);
        return didPart;
      }
      console.log('❌ No credential definition ID available, using unknown-issuer-did');
      return 'unknown-issuer-did';
    } catch (error) {
      console.warn('⚠️  Could not retrieve issuer DID from ACA-Py:', error.message);
      console.log('🔄 Falling back to credential definition extraction...');
      // Extract from credential definition as fallback
      if (BaseAgent.credentialDefinitionId) {
        const didPart = BaseAgent.credentialDefinitionId.split(':')[0];
        console.log('📄 Using DID from credential definition (fallback):', didPart);
        return didPart;
      }
      console.log('❌ No fallback available, using unknown-issuer-did');
      return 'unknown-issuer-did';
    }
  }

  static async issueCredential(req: Request, res: Response) {
    console.log('🔍 DEBUG: issueCredential called with body:', JSON.stringify(req.body, null, 2));
    const { connectionId, name, email, age, department, encryptedAttributes } = req.body;

    if (!connectionId) {
      return res.status(400).send({ error: 'connectionId is required' });
    }
    if (!BaseAgent.credentialDefinitionId) {
      return res
        .status(400)
        .send({ error: 'credentialDefinitionId is required' });
    }
    
    // Get the issuer DID
    const issuerDID = await CredentialController.getIssuerDID();
    console.log('Issuer DID:', issuerDID);

    let attributes;
    
    // Check if encrypted attributes are provided (legacy encrypted flow)
    if (encryptedAttributes && Array.isArray(encryptedAttributes)) {
      console.log('🔐 Using encrypted attributes from legacy encryption flow');
      // Process base64-encoded encrypted attributes
      const processedAttributes = encryptedAttributes.map(attr => {
        try {
          // Try to decode base64 and validate encrypted format
          const decodedValue = atob(attr.value);
          const encryptedData = JSON.parse(decodedValue);
          if (encryptedData.encrypted_data && encryptedData.iv) {
            // Valid base64-encoded encrypted format - use the base64 string
            console.log(`✅ Valid encrypted attribute: ${attr.name}`);
            return {
              name: attr.name,
              value: attr.value // Keep as base64 string for ACA-Py
            };
          } else {
            // Not encrypted format - use raw value
            return {
              name: attr.name,
              value: attr.value
            };
          }
        } catch (e) {
          // Base64 decoding or JSON parsing failed - use raw value
          console.log(`⚠️  Non-encrypted attribute: ${attr.name}`);
          return {
            name: attr.name,
            value: attr.value
          };
        }
      });
      
      attributes = [
        ...processedAttributes,
        {
          name: 'issuer_did',
          value: issuerDID
        }
      ];
    } else if (name || email || age || department) {
      // Use unencrypted attributes (new default flow)
      console.log('📝 Using unencrypted attributes - wallet will handle encryption for storage');
      attributes = [
        {
          name: 'name',
          value: name || ''
        },
        {
          name: 'email', 
          value: email || ''
        },
        {
          name: 'department',
          value: department || ''
        },
        {
          name: 'age',
          value: age || ''
        },
        {
          name: 'issuer_did',
          value: issuerDID
        }
      ].filter(attr => attr.value !== ''); // Remove empty attributes
    } else {
      return res.status(400).send({ error: 'Either individual attributes (name, email, department, age) or encryptedAttributes are required' });
    }
    if (!Array.isArray(attributes) || attributes.length === 0) {
      return res.status(400).send({
        error: 'attributes must be an array with at least one element',
      });
    }

    for (const attribute of attributes) {
      if (!attribute.name || !attribute.value) {
        return res
          .status(400)
          .send({ error: 'attributes must have a name and value' });
      }
    }
    try {
      console.log('🚀 Issuing credential with attributes:', attributes.map(attr => ({ 
        name: attr.name, 
        encrypted: typeof attr.value === 'string' && attr.value.includes('encrypted_data') ? 'YES' : 'NO',
        valueLength: attr.value.length,
        valueSample: attr.value.substring(0, 50) + '...'
      })));
      
      const result = await apiFetch(issueCredential(), 'POST', {
        connection_id: connectionId,
        credential_preview: {
          '@type': 'issue-credential/2.0/credential-preview',
          attributes
        },
        filter: {
          indy: {
            cred_def_id: BaseAgent.credentialDefinitionId
          }
        }
      });
      if (result) {
        res.status(200).send(result);
      } else {
        res.status(500).send({ error: 'issuing credential failed' });
      }
    } catch (error) {
      console.log("🚨 Full Error Details:", error);
      console.log("Error message:", error.message);
      console.log("Error stack:", error.stack);
      if (error.response) {
        console.log("ACA-Py Response Status:", error.response.status);
        console.log("ACA-Py Response Data:", error.response.data);
      }
      res.status(500).send({ error: error.message });
    }
  }

  // New method: Issue credential with wallet-encrypted attributes via DIDComm
  static async issueCredentialEncrypted(req: Request, res: Response) {
    console.log('🚀 [V2 ENCRYPTED ENDPOINT] issueCredentialEncrypted called with:', JSON.stringify(req.body, null, 2));
    const { connectionId, formData, walletAuth } = req.body;

    if (!connectionId) {
      return res.status(400).send({ error: 'connectionId is required' });
    }
    if (!formData || !walletAuth) {
      return res.status(400).send({ error: 'formData and walletAuth are required' });
    }
    if (!BaseAgent.credentialDefinitionId) {
      return res.status(400).send({ error: 'credentialDefinitionId is required' });
    }

    try {
      // Get issuer DID
      const issuerDID = await CredentialController.getIssuerDID();
      console.log('🆔 Using issuer DID:', issuerDID);

      // Encrypt each attribute with wallet credentials
      const encryptedAttributes = [];
      
      for (const [attrName, attrValue] of Object.entries(formData)) {
        if (attrName !== '' && attrValue !== '') {
          const encrypted = await CredentialController.encryptWithWalletKey(
            attrValue as string, 
            walletAuth.password, 
            walletAuth.username
          );
          encryptedAttributes.push({
            name: attrName,
            value: encrypted // Base64-encoded encrypted JSON
          });
        }
      }

      // Add issuer DID (not encrypted)
      encryptedAttributes.push({
        name: 'issuer_did',
        value: issuerDID
      });

      console.log('🔐 Encrypted attributes for DIDComm:', encryptedAttributes.map(a => ({ name: a.name, encrypted: a.value.length > 50 })));

      // Send through ACA-Py DIDComm protocol
      const result = await apiFetch(issueCredential(), 'POST', {
        connection_id: connectionId,
        credential_preview: {
          attributes: encryptedAttributes
        },
        filter: {
          indy: {
            cred_def_id: BaseAgent.credentialDefinitionId
          }
        }
      });

      if (result) {
        console.log('✅ Encrypted credential offer sent via DIDComm');
        res.status(200).send(result);
      } else {
        res.status(500).send({ error: 'issuing encrypted credential failed' });
      }
    } catch (error) {
      console.error('❌ Error issuing encrypted credential:', error);
      res.status(500).send({ error: error.message });
    }
  }

  // Helper: Encrypt value with wallet credentials (server-side version)
  static async encryptWithWalletKey(value: string, password: string, username: string): Promise<string> {
    try {
      // Derive same key as web wallet uses
      const salt = Buffer.from(username + "_ssi_wallet_salt", 'utf8');
      const key = crypto.pbkdf2Sync(password, salt, 100000, 32, 'sha256');
      
      // Encrypt with AES-GCM (Node.js version)
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      
      let encrypted = cipher.update(value, 'utf8');
      encrypted = Buffer.concat([encrypted, cipher.final()]);
      const authTag = cipher.getAuthTag();
      
      // Combine encrypted data and auth tag  
      const encryptedWithTag = Buffer.concat([encrypted, authTag]);
      
      const encryptedData = {
        encrypted_data: encryptedWithTag.toString('base64'),
        iv: iv.toString('base64')
      };
      
      // Return as base64-encoded JSON (same format as web wallet)
      return Buffer.from(JSON.stringify(encryptedData)).toString('base64');
    } catch (error) {
      console.error('❌ Server-side encryption failed:', error);
      throw error;
    }
  }

  static async issuedCredential(req: Request, res: Response) {
    const { credentialId } = req.query;

    try {
      const result = await apiFetch(getIssuedCredential(credentialId), 'GET');
      if (result) {
        res.status(200).send(result);
      } else {
        res.status(500).send({ error: 'issuing credential failed' });
      }
    } catch (error) {
      res.status(500).send({ error: error.message });
    }
  }
}
