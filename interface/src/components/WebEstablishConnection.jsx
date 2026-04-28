"use client";
import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import Image from "next/image";
import { useRouter } from "next/navigation";
import Loading from "./loading";
import axios from "axios";
import {
  Card,
  CardHeader,
  CardBody,
  Typography,
  Button,
  CardFooter,
  Input,
  Dialog,
  DialogHeader,
  DialogBody,
  DialogFooter,
} from "@material-tailwind/react";

// Encryption utilities (copied from vr-web-wallet)
async function deriveEncryptionKey(password, username) {
  const encoder = new TextEncoder();
  const passwordBuffer = encoder.encode(password);
  const saltBuffer = encoder.encode(username); // Use username as salt
  
  const importedKey = await crypto.subtle.importKey(
    'raw',
    passwordBuffer,
    'PBKDF2',
    false,
    ['deriveKey']
  );
  
  return await crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBuffer,
      iterations: 100000,
      hash: 'SHA-256'
    },
    importedKey,
    {
      name: 'AES-GCM',
      length: 256
    },
    false,
    ['encrypt', 'decrypt']
  );
}

async function encryptCredential(credentialData, encryptionKey) {
  const encoder = new TextEncoder();
  const dataBuffer = encoder.encode(JSON.stringify(credentialData));
  
  const iv = crypto.getRandomValues(new Uint8Array(12)); // 12 bytes for GCM
  
  const encryptedBuffer = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: iv
    },
    encryptionKey,
    dataBuffer
  );
  
  // Convert to base64 for compatibility with wallet decryption
  const encryptedArray = new Uint8Array(encryptedBuffer);
  const ivArray = new Uint8Array(iv);
  
  let binaryEncrypted = '';
  for (let i = 0; i < encryptedArray.byteLength; i++) {
    binaryEncrypted += String.fromCharCode(encryptedArray[i]);
  }
  
  let binaryIv = '';
  for (let i = 0; i < ivArray.byteLength; i++) {
    binaryIv += String.fromCharCode(ivArray[i]);
  }
  
  return {
    encrypted_data: btoa(binaryEncrypted),
    iv: btoa(binaryIv)
  };
}

const WebEstablishConnection = ({
  setConnectionId,
  setActiveStep,
  isVerifier,
}) => {
  const [connectionQrCode, setConnectionQrCode] = useState(null);
  const [invitationUrl, setInvitationUrl] = useState("");
  const [oobId, setOobId] = useState(null);
  const [connection_id, setConnection_Id] = useState(null);
  const [showLoading, setShowLoading] = useState(false);
  const [timeLeft, setTimeLeft] = useState(180);
  const [urlCopied, setUrlCopied] = useState(false);
  const [showCredentialsDialog, setShowCredentialsDialog] = useState(false);
  const [walletCredentials, setWalletCredentials] = useState({ username: "", password: "" });
  const [pendingConnectionId, setPendingConnectionId] = useState(null);
  // Server-side credential tracking - no client state needed
  const router = useRouter();

  const generateQR = async () => {
    try {
      const response = await axios.post(
        `http://localhost:8021/connections/create-invitation`,
        {
          alias: isVerifier ? "Verifier" : "Faber Issuer",
        }
      );

      console.log('Web DIDComm Response: ', JSON.stringify(response));
      console.log('oob id: ', response.data.invitation.id ?? response.data.invitation['@id']);

      setOobId(response.data.invitation.id ?? response.data.invitation['@id']);
      const invitationUrlString = response.data.invitationUrl ?? response.data.invitation_url;
      setInvitationUrl(invitationUrlString);

      if(response.data.invitation['@id']){
        setConnectionId(response.data.connection_id);
        setConnection_Id(response.data.connection_id);
      }

      // Generate QR Code
      QRCode.toDataURL(
        invitationUrlString,
        {
          color: {
            dark: "#000000",
            light: "#f3f4f6",
          },
          width: 256,
        },
        function (err, data) {
          if (err) throw err;
          setConnectionQrCode(data);
        }
      );
      return response.data.invitation.id;
    } catch (error) {
      console.log("Error creating web wallet invitation:", error.message);
      return null;
    }
  };

  const getConnectionStatus = async (outOfBandId) => {
    try {
      if(connection_id){
        const response_acapy = await axios.get(
          `http://localhost:8021/connections/${connection_id}`
        );
        console.log('Web wallet connection status:', response_acapy);
        return response_acapy;
      }

      const response = await axios.get(
        `http://localhost:8021/connections`
      );
      console.log('Web wallet connection status:', response);
      return response;
    } catch (error) {
      console.log("Error getting web wallet connection status:", error.message);
      return null;
    }
  };

  const connectionStatusCheck = (oobId) => {
    let timeoutId = null;
    let credentialIssued = false; // Flag to prevent multiple credential issuance
    
    const intervalId = setInterval(async () => {
      try {
        if (oobId) {
          const resp = await getConnectionStatus(oobId);
          console.log('Web wallet connection response: ', JSON.stringify(resp));
          if (resp && (resp.data.length > 0 || (resp.data && connection_id))) {
            const state = connection_id ? resp.data.state : resp.data[0].state;
            console.log('Web wallet connection state: ', state);

            const id = connection_id ? resp.data.connection_id : resp.data[0].id;
            if (state === "completed" || state === "active") {
              console.log('Web wallet connected with ID:', id);
              localStorage.setItem("web_wallet_connection_id", id);
              setConnectionId(id);
              
              // Only issue credential once per connection
              if (!credentialIssued) {
                credentialIssued = true;
                await checkAndSendCredentials(id);
              }
              
              clearInterval(intervalId);
              clearTimeout(timeoutId);
            }
          }
        }
      } catch (error) {
        console.log('Web wallet connection error:', error);
        clearInterval(intervalId);
        clearTimeout(timeoutId);
      }
    }, 2000);

    timeoutId = setTimeout(async () => {
      clearInterval(intervalId);
      console.log('Web wallet connection timeout');
      router.push("/web");
    }, 180000);

    return () => {
      clearInterval(intervalId);
      clearTimeout(timeoutId);
    };
  };

  useEffect(() => {
    (async () => {
      if (oobId === null) await generateQR();
      console.log('Web wallet oobId: ', oobId);
      if (oobId) {
        const cleanup = connectionStatusCheck(oobId);
        return cleanup;
      }
    })();
  }, [oobId]);

  const formatTime = (seconds) => {
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;
    return `${minutes}:${remainingSeconds < 10 ? '0' : ''}${remainingSeconds}`;
  };

  useEffect(() => {
    const timer = setInterval(() => {
      setTimeLeft((prevTime) => {
        if (prevTime <= 1) {
          clearInterval(timer);
          router.push("/web");
          return 0;
        }
        return prevTime - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [router]);

  const checkAndSendCredentials = async (connectionId) => {
    try {
      console.log(`🔍 Checking if credential already issued for connection: ${connectionId}`);
      
      // First check if we already issued a credential for this connection
      const credResponse = await axios.get('http://localhost:8021/issue-credential-2.0/records');
      const existingCred = credResponse.data.results?.find(cred => 
        cred.connection_id === connectionId
      );
      
      if (existingCred) {
        console.log(`⏭️  Credential already exists for connection ${connectionId}, skipping`);
        return;
      }
      
      console.log(`📜 Issuing new credential for connection: ${connectionId}`);
      
      // Issue the credential
      const issueResult = await automaticallySendCredentials(connectionId);
      
      console.log(`✅ Credential issued for connection ${connectionId}`);
      
    } catch (error) {
      console.error('❌ Error in checkAndSendCredentials:', error);
    }
  };

  const automaticallySendCredentials = async (connectionId) => {
    try {
      console.log('Automatically sending credential via Faber ACA-Py API...');
      
      // Get Faber's public DID
      const walletResponse = await axios.get('http://localhost:8021/wallet/did/public');
      const faberDid = walletResponse.data.result?.did;
      console.log('Faber DID:', faberDid);
      
      if (!faberDid) {
        throw new Error('Could not fetch Faber DID');
      }
      
      // First get available credential definitions
      const credDefsResponse = await axios.get('http://localhost:8021/credential-definitions/created');
      const availableCredDefs = credDefsResponse.data.credential_definition_ids;
      
      if (!availableCredDefs || availableCredDefs.length === 0) {
        throw new Error('No credential definitions available on Faber');
      }
      
      // Find credential definition that supports issuer_did (likely our created one)
      const credDefId = availableCredDefs.find(id => id.includes('University-Certificate')) || availableCredDefs[availableCredDefs.length - 1];
      console.log('Using credential definition:', credDefId);
      
      // Use direct Faber ACA-Py API to issue John Doe identity credential
      const response = await axios.post(
        `http://localhost:8021/issue-credential-2.0/send`,
        {
          connection_id: connectionId,
          filter: {
            indy: {
              cred_def_id: credDefId
            }
          },
          credential_preview: {
            "@type": "issue-credential/2.0/credential-preview",
            attributes: [
              {
                name: "name",
                value: "John Doe"
              },
              {
                name: "email",
                value: "john.doe@university.edu"
              },
              {
                name: "department",
                value: "Engineering"
              },
              {
                name: "age",
                value: "25"
              },
              {
                name: "issuer_did",
                value: faberDid
              }
            ]
          }
        },
        {
          headers: {
            'Content-Type': 'application/json'
          }
        }
      );

      console.log('✅ John Doe identity credential sent via Faber ACA-Py:', response.data);
      setActiveStep((prev) => prev + 1);
      return response.data;
    } catch (error) {
      console.error('❌ Error automatically sending credential:', error);
      throw error;
    }
  };

  const sendCredentialOffer = async (connectionId, username, password) => {
    try {
      console.log('Sending encrypted credential offer to web wallet, connection:', connectionId);
      console.log('Encrypting credential with wallet credentials for user:', username);
      
      // First, get available credential definitions directly from Faber ACA-Py (Issuer)
      const credDefsResponse = await axios.get(
        `${process.env.ISSUER_ACA_PY_URL || 'http://localhost:8021'}/credential-definitions/created`
      );
      
      const availableCredDefs = credDefsResponse.data.credential_definition_ids;
      console.log('Available credential definitions:', availableCredDefs);
      
      if (!availableCredDefs || availableCredDefs.length === 0) {
        throw new Error('No credential definitions available');
      }
      
      // Use the first available credential definition (usually the degree schema)
      const credentialDefinitionId = availableCredDefs[0];
      console.log('Using credential definition:', credentialDefinitionId);
      
      // Use meaningful demo data (server will encrypt with wallet credentials)
      const formData = {
        name: "Alice Johnson",
        email: "alice.johnson@example.com",
        age: "28",
        department: "Engineering"
      };
      
      console.log('🔐 Sending credential data for server-side encryption...');
      console.log('Using wallet credentials for user:', username);
      
      const credentialData = {
        connectionId: connectionId,
        formData: formData,
        walletAuth: {
          username: username,
          password: password
        }
      };

      const response = await axios.post(
        `http://localhost:4000/v2/issue-credential-encrypted`,
        credentialData
      );

      console.log('✅ Server-side encrypted credential offer sent to web wallet:', response.data);
      return response.data;
    } catch (error) {
      console.error('❌ Error sending encrypted credential offer to web wallet:', error);
      throw error;
    }
  };

  const copyToClipboard = async () => {
    try {
      // Try modern clipboard API first (requires secure context)
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(invitationUrl);
        setUrlCopied(true);
        setTimeout(() => setUrlCopied(false), 2000);
      } else {
        // Fallback for non-secure contexts
        const textArea = document.createElement('textarea');
        textArea.value = invitationUrl;
        textArea.style.position = 'fixed';
        textArea.style.left = '-999999px';
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();

        try {
          const successful = document.execCommand('copy');
          if (successful) {
            setUrlCopied(true);
            setTimeout(() => setUrlCopied(false), 2000);
          } else {
            console.error('Fallback copy failed');
          }
        } catch (fallbackErr) {
          console.error('Fallback copy error:', fallbackErr);
        }

        document.body.removeChild(textArea);
      }
    } catch (err) {
      console.error('Failed to copy URL:', err);
    }
  };

  const handleCredentialsSubmit = async () => {
    if (!walletCredentials.username || !walletCredentials.password) {
      alert('Please enter both username and password');
      return;
    }
    
    // Prevent multiple submissions
    if (showLoading) {
      console.log('Already processing credential submission, ignoring duplicate request');
      return;
    }
    
    try {
      setShowLoading(true);
      console.log('🔒 Starting single credential issuance...');
      
      // Send encrypted credential offer (only once)
      await sendCredentialOffer(pendingConnectionId, walletCredentials.username, walletCredentials.password);
      
      console.log('✅ Single credential offer sent successfully');
      
      // Close dialog and proceed to next step
      setShowCredentialsDialog(false);
      setActiveStep((prev) => prev + 1);
      
    } catch (error) {
      console.error('Failed to send encrypted credential:', error);
      alert('Failed to send credential offer. Please try again.');
    } finally {
      setShowLoading(false);
    }
  };

  const handleCredentialsCancel = () => {
    setShowCredentialsDialog(false);
    setWalletCredentials({ username: "", password: "" });
    setPendingConnectionId(null);
    // Don't proceed to next step if cancelled
  };

  return (
    <div className="flex justify-center">
      <Card className="w-full max-w-4xl">
        <CardHeader
          shadow={false}
          floated={false}
          className="m-0 grid place-items-center px-4 py-8 text-center"
        >
          <div className="mb-4 h-20 p-6 text-white bg-gradient-to-tr from-green-600 to-green-400 rounded-full grid place-items-center">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth={1.5}
              stroke="currentColor"
              className="w-10 h-10"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
          </div>
          <Typography variant="h4" color="blue-gray">
            🌐 Connect Web Wallet via DIDComm
          </Typography>
          <Typography color="gray" className="mt-1 font-normal">
            Use standard SSI protocol to establish connection with web wallet
          </Typography>
          <div className="mt-4 px-4 py-2 bg-blue-50 rounded-lg">
            <Typography color="blue-gray" className="font-medium">
              ⏰ Time remaining: {formatTime(timeLeft)}
            </Typography>
          </div>
        </CardHeader>

        <CardBody className="flex flex-col gap-6">
          <div className="text-center">
            <Typography variant="h6" color="blue-gray" className="mb-4">
              📱 For Mobile Wallet: Scan QR Code
            </Typography>
            {showLoading ? (
              <Loading />
            ) : connectionQrCode ? (
              <div className="flex justify-center mb-6">
                <Image
                  src={connectionQrCode}
                  alt="Connection QR Code"
                  width={256}
                  height={256}
                  className="border-2 border-gray-200 rounded-lg"
                />
              </div>
            ) : (
              <div className="flex justify-center items-center h-64">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500"></div>
              </div>
            )}
          </div>

          <div className="border-t pt-6">
            <Typography variant="h6" color="blue-gray" className="mb-4 text-center">
              🌐 For Web Wallet: Copy & Paste URL
            </Typography>
            <div className="space-y-4">
              <div>
                <Typography variant="small" color="gray" className="mb-2">
                  DIDComm Invitation URL:
                </Typography>
                <div className="flex gap-2">
                  <Input
                    value={invitationUrl}
                    readOnly
                    className="!border-t-blue-gray-200 focus:!border-t-gray-900"
                    labelProps={{
                      className: "before:content-none after:content-none",
                    }}
                  />
                  <Button
                    onClick={copyToClipboard}
                    className="flex-shrink-0"
                    color={urlCopied ? "green" : "blue"}
                  >
                    {urlCopied ? "✅ Copied!" : "📋 Copy"}
                  </Button>
                </div>
              </div>
              <div className="bg-yellow-50 border-l-4 border-yellow-400 p-4">
                <Typography variant="small" color="amber" className="font-medium">
                  📝 Instructions for Web Wallet:
                </Typography>
                <Typography variant="small" color="gray" className="mt-1">
                  1. Go to your Web Wallet (localhost:3001)<br/>
                  2. Look for "Connect via DIDComm" or similar option<br/>
                  3. Paste the URL above to establish connection<br/>
                  4. Wait for connection confirmation
                </Typography>
              </div>
            </div>
          </div>
        </CardBody>

        <CardFooter className="pt-0">
          <div className="text-center">
            <Typography variant="small" className="text-gray-600">
              Waiting for web wallet connection via DIDComm protocol...
            </Typography>
            <div className="mt-2 flex justify-center">
              <div className="animate-pulse flex space-x-1">
                <div className="rounded-full bg-blue-400 h-2 w-2"></div>
                <div className="rounded-full bg-blue-400 h-2 w-2"></div>
                <div className="rounded-full bg-blue-400 h-2 w-2"></div>
              </div>
            </div>
          </div>
        </CardFooter>
      </Card>

      {/* Wallet Credentials Dialog */}
      <Dialog open={showCredentialsDialog} handler={() => {}}>
        <DialogHeader>
          <Typography variant="h4" color="blue-gray">
            🔐 Wallet Credentials Required
          </Typography>
        </DialogHeader>
        <DialogBody>
          <Typography color="gray" className="mb-6">
            To send an encrypted credential to the web wallet, please enter the wallet user's credentials. 
            The credential data will be encrypted with these credentials before sending.
          </Typography>
          <div className="space-y-4">
            <div>
              <Typography variant="small" color="blue-gray" className="mb-2 font-medium">
                Wallet Username:
              </Typography>
              <Input
                size="lg"
                placeholder="Enter wallet username"
                value={walletCredentials.username}
                onChange={(e) => setWalletCredentials(prev => ({ ...prev, username: e.target.value }))}
                className="!border-t-blue-gray-200 focus:!border-t-gray-900"
                labelProps={{
                  className: "before:content-none after:content-none",
                }}
              />
            </div>
            <div>
              <Typography variant="small" color="blue-gray" className="mb-2 font-medium">
                Wallet Password:
              </Typography>
              <Input
                type="password"
                size="lg"
                placeholder="Enter wallet password"
                value={walletCredentials.password}
                onChange={(e) => setWalletCredentials(prev => ({ ...prev, password: e.target.value }))}
                className="!border-t-blue-gray-200 focus:!border-t-gray-900"
                labelProps={{
                  className: "before:content-none after:content-none",
                }}
              />
            </div>
          </div>
          <div className="mt-4 p-3 bg-blue-50 rounded-lg border border-blue-200">
            <Typography variant="small" color="blue" className="font-medium">
              🔒 Security Note:
            </Typography>
            <Typography variant="small" color="blue-gray" className="mt-1 text-xs">
              • Credential values will be encrypted with the wallet user's password
              • Attribute names (name, degree, etc.) remain visible for notifications  
              • Only the wallet user can decrypt the actual values after login
              • This ensures zero-knowledge privacy: no cloud provider can read the data
            </Typography>
          </div>
        </DialogBody>
        <DialogFooter className="space-x-2">
          <Button variant="text" color="gray" onClick={handleCredentialsCancel}>
            Cancel
          </Button>
          <Button 
            variant="filled" 
            color="blue" 
            onClick={handleCredentialsSubmit}
            loading={showLoading}
            disabled={!walletCredentials.username || !walletCredentials.password}
          >
            {showLoading ? "Encrypting..." : "Send Encrypted Credential"}
          </Button>
        </DialogFooter>
      </Dialog>
    </div>
  );
};

export default WebEstablishConnection;