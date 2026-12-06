import type { DatabaseSslMode } from './config';

export const AUDIT_RETENTION_DAYS = 90;

export type RetentionTrigger = 'admin' | 'scheduled';

export interface RetentionPurgeOptions {
  now: Date;
  actorUserId: string | null;
  trigger: RetentionTrigger;
  requestReference?: string;
}

export interface RetentionPurgeResult {
  cutoff: Date;
  deleted: number;
  boundaryRetained: number;
  newer: number;
  anonymisedAdmins: number;
  activeAdmins: number;
}

export interface RetentionPreview {
  olderThanCutoff: number;
  atCutoff: number;
  newerThanCutoff: number;
  disabledAdminsPastWindow: number;
  disabledAdminsWithinWindow: number;
  activeAdmins: number;
}

export interface RetentionBoundaryVerification {
  status: 'pass' | 'fail';
  boundaryRetained: boolean;
  olderDeleted: boolean;
  newerUnchanged: boolean;
  catalogUnchanged: boolean;
  activeAdminIntact: boolean;
  disabledAdminAnonymised: boolean;
}

export interface AdminDataRequestOptions {
  email: string;
  requestReference: string;
  actorUserId: string;
}

export interface ExportedAdminUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExportedAdminProfile {
  disabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ExportedAdminAccount {
  id: string;
  providerId: string;
  accountId: string;
  createdAt: string;
  updatedAt: string;
}

export interface ExportedAdminSession {
  id: string;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
  ipAddress: string | null;
  userAgent: string | null;
}

export interface ExportedAdminAuditEvent {
  id: string;
  action: string;
  entity: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface ExportedAdminLoginFailure {
  throttleKey: string;
  failureCount: number;
  windowStartedAt: string;
  updatedAt: string;
}

export interface ExportedAdminVerification {
  id: string;
  identifier: string;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminDataExport {
  user: ExportedAdminUser;
  adminProfile: ExportedAdminProfile;
  accounts: ExportedAdminAccount[];
  sessions: ExportedAdminSession[];
  auditEvents: ExportedAdminAuditEvent[];
  loginFailures: ExportedAdminLoginFailure[];
  verifications: ExportedAdminVerification[];
}

export interface AdminDataDeletionResult {
  targetUserId: string;
  anonymisedAdmins: number;
  deletedAccounts: number;
  deletedSessions: number;
  deletedLoginFailures: number;
  deletedVerifications: number;
}

export function retentionCutoff(now: Date): Date {
  void now;
  throw new Error('Not implemented');
}

export async function runRetentionPurge(
  databaseUrl: string,
  options: RetentionPurgeOptions,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<RetentionPurgeResult> {
  void databaseUrl;
  void options;
  void databaseSsl;
  throw new Error('Not implemented');
}

export async function previewRetention(
  databaseUrl: string,
  now: Date,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<RetentionPreview> {
  void databaseUrl;
  void now;
  void databaseSsl;
  throw new Error('Not implemented');
}

export async function verifyRetentionBoundaries(
  databaseUrl: string,
  actorUserId: string,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<RetentionBoundaryVerification> {
  void databaseUrl;
  void actorUserId;
  void databaseSsl;
  throw new Error('Not implemented');
}

export async function exportAdminData(
  databaseUrl: string,
  options: AdminDataRequestOptions,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<AdminDataExport> {
  void databaseUrl;
  void options;
  void databaseSsl;
  throw new Error('Not implemented');
}

export async function deleteAdminData(
  databaseUrl: string,
  options: AdminDataRequestOptions,
  databaseSsl: DatabaseSslMode = 'disable',
): Promise<AdminDataDeletionResult> {
  void databaseUrl;
  void options;
  void databaseSsl;
  throw new Error('Not implemented');
}
