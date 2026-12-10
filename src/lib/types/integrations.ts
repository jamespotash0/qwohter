/**
 * Integration Types and Interfaces
 *
 * Defines all integration-related types for third-party services
 */

// ============================================================================
// Integration Types
// ============================================================================

export type IntegrationType = 'google_docs' | 'dropbox';

export type StorageProvider = 'google_drive' | 'dropbox';

export type ConnectionStatus = 'Connected' | 'Disconnected' | 'Error' | 'Connecting';

// ============================================================================
// General Integration Interface
// ============================================================================

export interface Integration {
  id: string;
  organization_id: string;
  integration_type: IntegrationType;
  integration_name: string;
  is_connected: boolean;
  connection_status: ConnectionStatus;
  last_connection_check_at: string | null;
  settings: Record<string, any>;
  connection_error: string | null;
  created_at: string;
  updated_at: string;
}

// ============================================================================
// Integration Card Display Types
// ============================================================================

export interface IntegrationCardData {
  type: IntegrationType;
  name: string;
  description: string;
  logoUrl: string;
  isConnected: boolean;
  connectionStatus: ConnectionStatus;
  lastSync?: string | null;
  features: string[];
}

// ============================================================================
// Google Docs Integration Types
// Now org-level: one token per organization, connected by an admin
// ============================================================================

export interface GoogleOAuthToken {
  id: string;
  organization_id: string;
  connected_by_user_id: string | null;  // Admin who connected
  token_expires_at: string;
  scopes: string[];
  google_email: string | null;
  google_name: string | null;
  drive_folder_id: string | null;       // Shared folder for documents
  is_valid: boolean;
  last_used_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface GoogleOAuthCallbackParams {
  code: string;
  state: string;
}

export interface GoogleOAuthState {
  organization_id: string;
  user_id: string;
  return_url: string;
  nonce: string;
}

export interface GoogleTokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  token_type: string;
  scope: string;
}

export interface GoogleUserInfo {
  email: string;
  name: string;
  picture?: string;
}
