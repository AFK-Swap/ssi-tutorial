# SSI Tutorial - ACA-Py Backend

## Prerequisites

```bash
# Node.js >= 16
# Python >= 3.12
# Ngrok account (for public endpoints)
```

## ACA-Py Setup

### Clone ACA-Py
```bash
git clone -b 0.12.3 https://github.com/openwallet-foundation/acapy.git
cd acapy/demo
```

### Update asyncpg version
```bash
sed -i 's/asyncpg.*/asyncpg~=0.28.0/' requirements.txt
```

### Install requirements
```bash
python3 -m pip install -r requirements.txt

# If Python >= 3.12 on Debian/Ubuntu:
python3 -m pip install -r requirements.txt --break-system-packages
```

### Start Faber (Issuer)
```bash
cd acapy/demo
LEDGER_URL=https://test.bcovrin.vonx.io AGENT_ENDPOINT=https://<faber-ngrok-url> ./run_demo faber
```

### Start Alice (Verifier)
```bash
cd acapy/demo
LEDGER_URL=https://test.bcovrin.vonx.io AGENT_ENDPOINT=https://<alice-ngrok-url> ./run_demo alice
```

---

## Backend Setup

```bash
cd acapy-backend
yarn install
cp .env.sample .env

# Edit .env with correct ports
# ISSUER_ACA_PY_URL=http://localhost:8021
# VERIFIER_ACA_PY_URL=http://localhost:8031
```

### Start Backend
```bash
# Terminal 1: Issuer
yarn issuer    # Runs on http://localhost:4000

# Terminal 2: Verifier
yarn verifier  # Runs on http://localhost:4002
```

---

## Scenario: Faber (Issuer) → Holder → Alice (Verifier)

---

## Quick Start

### 1. Start ngrok
```bash
ngrok start --all
# OR individually:
ngrok http 8020  # Issuer
ngrok http 8030  # Verifier
```

### 2. Start ACA-Py Agents (after ngrok URLs ready)
- Faber (Issuer) - Terminal
- Alice (Verifier) - Terminal

### 3. Start Backend APIs
- Issuer (localhost:4000)
- Verifier (localhost:4002)

---

## API Endpoints

### Issuer (localhost:4000)

| Endpoint | Method | Body |
|---------|--------|------|
| `/v2/create-invitation` | POST | `{"label": "Holder", "alias": "holder"}` |
| `/v2/issue-credential` | POST | `{"connectionId": "...", "name": "John", "email": "x@y.com", "age": "25", "department": "CS"}` |
| `/v2/connections` | GET | - |
| `/v2/wallet-dids` | GET | - |

### Verifier (localhost:4002)

| Endpoint | Method | Body |
|---------|--------|------|
| `/v2/create-invitation` | POST | `{"label": "Holder", "alias": "holder"}` |
| `/v2/send-proof-request` | POST | `{"connectionId": "...", "proofRequestlabel": "Verify", "version": "1.0.0", ...}` |
| `/v2/proof-records` | GET | - |
| `/v2/validate-proof` | POST | `{"proofRecordId": "..."}` |
| `/v2/connections` | GET | - |

---

## Flow

1. **Alice** calls `/v2/create-invitation` → gets QR code
2. **Holder** scans QR with mobile wallet
3. Connection active
4. **Alice** calls `/v2/send-proof-request`
5. **Holder** presents proof from wallet
6. **Alice** validates with `/v2/validate-proof`

---

## cURL Examples

### Create Invitation (Verifier)
```bash
curl -X POST http://localhost:4002/v2/create-invitation \
  -H "Content-Type: application/json" \
  -d '{"label": "Holder", "alias": "holder"}'
```

### Send Proof Request
```bash
curl -X POST http://localhost:4002/v2/send-proof-request \
  -H "Content-Type: application/json" \
  -d '{
    "connectionId": "<connection_id>",
    "proofRequestlabel": "Identity Verification",
    "version": "1.0.0",
    "requestedAttributes": {
      "name": {"name": "name", "restrictions": [{"schema_name": "Identity_Schema"}]},
      "email": {"name": "email", "restrictions": [{"schema_name": "Identity_Schema"}]}
    },
    "requestedPredicates": {
      "age": {"name": "age", "p_type": ">=", "p_value": 18, "restrictions": [{"schema_name": "Identity_Schema"}]}
    }
  }'
```

### Issue Credential
```bash
curl -X POST http://localhost:4000/v2/issue-credential \
  -H "Content-Type: application/json" \
  -d '{
    "connectionId": "<connection_id>",
    "name": "John Doe",
    "email": "john@example.com",
    "age": "25",
    "department": "Computer Science"
  }'
```

---

## Environment Variables

```bash
ISSUER_ACA_PY_URL=http://localhost:8021
VERIFIER_ACA_PY_URL=http://localhost:8031
ISSUER_API_PORT=4000
VERIFIER_API_PORT=4002
```