export type WebhookSettings = { enabled: boolean; url: string; author: string; eventTypes: string[] }

export type ServerSettings = {
  serverName: string
  showWelcomeMessage: boolean
  welcomeMessage: string
  gsAddress: string
  nasAddress: string
  nasPort: string
  nasAddressHttps: string
  nasPortHttps: string
  payloadServerAddress: string
  enableHttps: boolean
  certPath: string
  keyPath: string
  enableHttpsExploitWii: boolean
  certDerPathWii: string
  keyPathWii: string
  enableHttpsExploitDS: boolean
  certDerPathDS: string
  wiiCertDerPathDS: string
  keyPathDS: string
  frontendAddress: string
  frontendBackendAddress: string
  backendAddress: string
  backendFrontendAddress: string
  databaseAddress: string
  databaseName: string
  username: string
  password?: string
  hasPassword: boolean
  allowDefaultDolphinKeys: boolean
  allowNoSSLCheatClients: boolean
  requirePayloadFeatures: boolean
  allowConnectWithoutDeviceID: boolean
  allowMultipleDeviceIDs: string
  logLevel: number
  logOutput: string
  keepRevokedBans: boolean
  banHistoryDays: number
  profilesEnabled: boolean
  updatesEnabled: boolean
  updatesRepository: string
  updatesCheckIntervalMinutes: number
  logEventsToDatabase: boolean
  webhooks: WebhookSettings[]
  hasApiSecret: boolean
  regenerateApiSecret?: boolean
}

export const LOG_LEVELS = [
  { value: 0, label: "Nothing" },
  { value: 1, label: "General only" },
  { value: 2, label: "General and errors" },
  { value: 3, label: "Also warnings" },
  { value: 4, label: "Everything, for finding problems" },
]

export const LOG_OUTPUTS = [
  { value: "StdOutAndFile", label: "Console and file" },
  { value: "StdOut", label: "Console only" },
  { value: "None", label: "Nothing" },
]

export const DEVICE_ID_MODES = [
  { value: "strict", label: "No, one console only" },
  { value: "SameIPAddress", label: "Yes, from the same IP address" },
  { value: "always", label: "Yes, from anywhere" },
]

/** An event a webhook can report, as the server names it. */
export type EventType = { type: string; category: string; label: string }
