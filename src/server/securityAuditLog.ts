import { randomUUID } from 'node:crypto';
import { adminDatabase, getAdminConfigStatus } from './adminFirebase';
import { redactSensitiveFields } from './inputSecurity';

export interface SecurityAuditEvent {
  id: string;
  action: string;
  actorId?: string;
  actorEmail?: string;
  clientId?: string;
  ip: string;
  userAgent?: string;
  outcome: 'success' | 'failure' | 'denied';
  details?: Record<string, unknown>;
  timestamp: string;
}

const MAX_IN_MEMORY_LOGS = 500;
const inMemoryAuditBuffer: SecurityAuditEvent[] = [];

export function recordSecurityEvent(
  event: Omit<SecurityAuditEvent, 'id' | 'timestamp'>
): SecurityAuditEvent {
  const safeDetails = event.details
    ? (redactSensitiveFields(event.details) as Record<string, unknown>)
    : undefined;

  const entry: SecurityAuditEvent = {
    id: randomUUID(),
    action: String(event.action).slice(0, 120),
    ...(event.actorId ? { actorId: String(event.actorId).slice(0, 128) } : {}),
    ...(event.actorEmail ? { actorEmail: String(event.actorEmail).toLowerCase().slice(0, 254) } : {}),
    ...(event.clientId ? { clientId: String(event.clientId).slice(0, 128) } : {}),
    ip: String(event.ip || 'unknown').slice(0, 64),
    ...(event.userAgent ? { userAgent: String(event.userAgent).slice(0, 200) } : {}),
    outcome: event.outcome,
    ...(safeDetails ? { details: safeDetails } : {}),
    timestamp: new Date().toISOString(),
  };

  inMemoryAuditBuffer.unshift(entry);
  if (inMemoryAuditBuffer.length > MAX_IN_MEMORY_LOGS) {
    inMemoryAuditBuffer.length = MAX_IN_MEMORY_LOGS;
  }

  // Persist append-only to Firestore when service account credentials are available.
  if (getAdminConfigStatus().mode === 'service_account_cert') {
    void adminDatabase()
      .collection('security_audit_logs')
      .doc(entry.id)
      .create(entry)
      .catch(() => {
        // Never disrupt user requests if async log sink is temporarily unavailable
      });
  }

  return entry;
}

export function listRecentSecurityEvents(limit = 100): SecurityAuditEvent[] {
  const safeLimit = Math.max(1, Math.min(limit, MAX_IN_MEMORY_LOGS));
  return inMemoryAuditBuffer.slice(0, safeLimit);
}

export function __resetSecurityAuditLogsForTests(): void {
  inMemoryAuditBuffer.length = 0;
}
