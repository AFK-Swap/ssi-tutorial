# SSI Tutorial API Endpoints

First copy env

```
cp .env.example .env
```

## ACA-Py Startup Commands

### Start ngrok (for each agent)

```bash
ngrok start --all 


#you will get two url like these 
#Forwarding                    https://b7b4-165-101-132-27.ngrok-free.app -> http://localhost:8020    faber                                                                                    
#Forwarding                    https://e880-165-101-132-27.ngrok-free.app -> http://localhost:8030    alice
```

### Start Faber (Issuer) ACA-Py

```bash
LEDGER_URL=https://test.bcovrin.vonx.io AGENT_ENDPOINT=https://<faber-ngrok-url> ./run_demo faber
```

### Start Alice (Verifier) ACA-Py

```bash
LEDGER_URL=https://test.bcovrin.vonx.io AGENT_ENDPOINT=<alice-ngrok-url> ./run_demo alice
```

---

## Backend Startup (different two terminal)

### Start ISSUER Backend

```bash
yarn issuer
# Runs on http://localhost:4000
```

### Start VERIFIER Backend

```bash
yarn verifier
# Runs on http://localhost:4002
```

---

## Issuer Server (Port 4000)

### 1. Create Invitation

```bash
POST http://localhost:4000/v2/create-invitation
Content-Type: application/json

{
    "label": "Demo Holder",
    "alias": "holder"
}
```

**Response:** Returns `connection_id` and QR code invitation

### 2. Issue Credential

```bash
POST http://localhost:4000/v2/issue-credential
Content-Type: application/json

{
    "connectionId": "<connection_id>",
    "name": "John Doe",
    "email": "john@example.com",
    "age": "25",
    "department": "Computer Science"
}
```

### 3. Get Connection Status

```bash
GET http://localhost:4000/v2/connections?connectionId=<connection_id>
```

### 4. Get Wallet DIDs

```bash
GET http://localhost:4000/v2/wallet-dids
```

---

## Verifier Server (Port 4002)

Run: `yarn verifier`

### 1. Create Invitation

```bash
POST http://localhost:4002/v2/create-invitation
Content-Type: application/json

{
    "label": "Demo Holder",
    "alias": "holder"
}
```

**Response:** Returns `connection_id` and QR code invitation

### 2. Send Proof Request

```bash
POST http://localhost:4002/v2/send-proof-request
Content-Type: application/json

{
    "connectionId": "<connection_id>",
    "proofRequestlabel": "Identity Verification",
    "version": "1.0.0",
    "requestedAttributes": {
        "name": {
            "name": "name",
            "restrictions": [{ "schema_name": "Identity_Schema" }]
        },
        "email": {
            "name": "email",
            "restrictions": [{ "schema_name": "Identity_Schema" }]
        }
    },
    "requestedPredicates": {
        "age": {
            "name": "age",
            "p_type": ">=",
            "p_value": 18,
            "restrictions": [{ "schema_name": "Identity_Schema" }]
        }
    }
}
```

**Note:** Field is `proofRequestlabel` (lowercase 'l')

### 3. Get Proof Records

```bash
GET http://localhost:4002/v2/proof-records
```

### 4. Validate Proof

```bash
POST http://localhost:4002/v2/validate-proof
Content-Type: application/json

{
    "proofRecordId": "<proof_record_id>"
}
```

### 5. Get Connection Status

```bash
GET http://localhost:4002/v2/connections?connectionId=<connection_id>
```

---

## Flow

1. **Holder** scans **Verifier's** QR code (create-invitation)
2. Connection becomes active
3. **Verifier** sends proof request
4. **Holder** presents proof
5. **Verifier** validates proof

