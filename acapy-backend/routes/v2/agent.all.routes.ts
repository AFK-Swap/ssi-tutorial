import express from 'express';

import { ConnectionController } from '../../controllers/v2/connection.controller';
import { AgentBasicController } from '../../controllers/v2/agent.basic.controller';
import { CredentialController } from '../../controllers/v2/credential.controller';
import { ProofController } from '../../controllers/v2/proof.controller';
const router = express.Router();

// Agent's Basic functionality
router.get('/wallet-dids', AgentBasicController.getWalletDids);
router.post('/create-schema', AgentBasicController.createSchema);
router.get('/schemas', AgentBasicController.getSchema);
router.post(
  '/credential-definition',
  AgentBasicController.createCredentialDefinition
);
router.get(
  '/credential-definitions',
  AgentBasicController.getCredentialDefinition
);
router.post('/send-message', AgentBasicController.sendMessage);

// Connection routes
router.post('/create-invitation', ConnectionController.createInvitation);
router.get('/connections', ConnectionController.getConnection);
router.get('/find-existing-connection', ConnectionController.findExistingConnection);

// Credential routes
router.post('/issue-credential', CredentialController.issueCredential);
router.post('/issue-credential-encrypted', CredentialController.issueCredentialEncrypted);
router.get('/issued-credentials', CredentialController.issuedCredential);

// Proof-request routes
router.post('/send-proof-request', ProofController.sendProofRequest);
router.get('/proof-records', ProofController.getProofRecords);
router.get('/proof-data/:proofRecordId', ProofController.getProofData);
router.post('/validate-proof', ProofController.validateProof);
router.post('/verify-proof', ProofController.verifyRawProof); // For Minecraft - raw proof verification with ACA-Py

// Minecraft SSI integration routes
router.post('/minecraft/create-proof-request', ProofController.createMinecraftProofRequest);
router.get('/minecraft/proof-status/:presExId', ProofController.getMinecraftProofStatus);
router.post('/verify-minecraft-proof', ProofController.verifyMinecraftProof); // Minecraft verifies proof via SSI-Tutorial (correct architecture)

// Trusted DID management routes (for admin interface)
router.get('/trusted-dids', ProofController.getTrustedDIDsAPI);
router.post('/trusted-dids', ProofController.addTrustedDIDAPI);
router.delete('/trusted-dids/:did', ProofController.removeTrustedDIDAPI);

// Debug and status routes
router.get('/trust-registry/status', ProofController.getTrustRegistryStatus);

export default router;
