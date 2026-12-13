# EasyTranz Load Balancing & Horizontal Cluster Topology

## 1. Load Balancing Tier

EasyTranz employs an Nginx reverse-proxy load balancer (`nginx.conf`) in front of clustered containerized application instances.

### 1.1 Traffic Routing Algorithm
- **Algorithm**: `least_conn` (Least-Connections). Routes incoming checkout requests to the backend container with the lowest number of active TCP connections.
- **Keepalive Pool**: Maintains an active pool of 64 persistent HTTP/1.1 connections to upstream backend pods to eliminate TCP handshake latency.

---

## 2. Health Check Probes

EasyTranz implements standardized container health endpoints:

### 2.1 Liveness Probe (`GET /healthz`)
- **Frequency**: Every 10 seconds.
- **Criteria**: Checks Node.js event loop responsiveness and heap memory ceiling. If unresponsive, the container orchestrator restarts the pod.

### 2.2 Readiness Probe (`GET /readyz`)
- **Frequency**: Every 5 seconds.
- **Criteria**: Verifies that the double-entry accounting ledger is balanced and fewer than 3 downstream payment circuit breakers are degraded. If false, traffic is diverted to sibling instances.

---

## 3. Circuit Breakers & Outage Protection

EasyTranz monitors 5 critical downstream dependencies (`src/server/infrastructure/circuit-breaker.ts`):
1. `MTN_MOMO_SWITCH` (MTN Mobile Money Gateway)
2. `TELECEL_CASH_SWITCH` (Telecel Cash Gateway)
3. `PAYSTACK_CARD_GATEWAY` (Visa / Mastercard Rails)
4. `SMS_GATEWAY` (Hubtel / GSM SMS Dispatcher)
5. `WHATSAPP_BUSINESS_API` (Meta Cloud API)

When an external provider fails 4 consecutive calls or times out, the circuit breaker transitions to `OPEN`, immediately returning an intelligible fallback or routing to alternate payment rails without hanging client connections.
