import BaseAgent from './agent.base';
import { Request, Response } from 'express';
import { apiFetch } from '../../utils/network-call';
import { createConnection, getConnection, getConnections } from '../../api_v1';

export class ConnectionController extends BaseAgent {
  static async createInvitation(req: Request, res: Response) {
    const { label, alias, domain } = req.body;
    console.log('creating invitation...');
    try {
      const result = await apiFetch(createConnection(), 'POST', {
        "accept": [
          "didcomm/aip1",
          "didcomm/aip2;env=rfc19"
        ],
        "alias": alias,
        "attachments": [
          {
            "id": "attachment-0",
            "type": "present-proof"
          }
        ],
        "goal": "To issue a graduate credential",
        "goal_code": "issue-vc",
        "handshake_protocols": [
          "https://didcomm.org/didexchange/1.0"
        ],
        "metadata": {},
        "my_label": label,
        "protocol_version": "1.1",
        "use_did_method": "did:peer:2",
        "use_public_did": false
      });

      // const result = await apiFetch(createConnection, 'POST', {
      //   my_label: label
      // });
      if (result) {
        res.status(200).send(result);
      } else {
        res.status(500).send({ error: 'creating invitation failed' });
      }
    } catch (error) {
      res.status(500).send({ error: error.message });
    }
  }

  static async getConnection(req: Request, res: Response) {
    const { connectionId, outOfBandId } = req.query;
    try {
      const result = await apiFetch(getConnection(connectionId), 'GET');
      if (result) {
        res.status(200).send(result);
      } else {
        res.status(500).send({ error: 'fetching connection details failed' });
      }
    } catch (error) {
      res.status(500).send({ error: error.message });
    }
  }

  // Find existing active connection by label/alias (for credential reuse)
  static async findExistingConnection(req: Request, res: Response) {
    const { label, alias } = req.query;
    try {
      console.log(`🔍 Looking for existing connection with label: ${label}, alias: ${alias}`);
      
      const result = await apiFetch(getConnections(), 'GET');
      
      if (result && result.results) {
        // Find active connection matching the label or alias
        const existingConnection = result.results.find((conn: any) => 
          conn.state === 'active' && 
          (conn.their_label === label || conn.alias === alias || conn.their_label === alias)
        );
        
        if (existingConnection) {
          console.log(`✅ Found existing active connection: ${existingConnection.connection_id}`);
          res.status(200).send({
            found: true,
            connection_id: existingConnection.connection_id,
            connection: existingConnection
          });
        } else {
          console.log(`❌ No active connection found for label: ${label}`);
          res.status(200).send({
            found: false,
            message: 'No active connection found for this issuer'
          });
        }
      } else {
        res.status(500).send({ error: 'Failed to fetch connections' });
      }
    } catch (error) {
      console.error('Error finding existing connection:', error);
      res.status(500).send({ error: error.message });
    }
  }
}
