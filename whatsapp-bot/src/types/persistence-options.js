/**
 * Tipos compartidos para checkJs en repositorios y servicios SQL.
 */

/**
 * @typedef {import('mssql').Transaction} SqlTransaction
 */

/**
 * @typedef {object} TransactionOptions
 * @property {SqlTransaction} [transaction]
 */

/**
 * @typedef {TransactionOptions & {
 *   limit?: number,
 *   attachmentRepo?: {
 *     listStoredKeysByConversationIds?: (
 *       conversationIds: string[],
 *       options?: TransactionOptions,
 *     ) => Promise<string[]>,
 *   },
 * }} RetentionBatchOptions
 */

/**
 * @typedef {TransactionOptions & {
 *   expectedStatus?: string,
 *   expectedRetryCount?: number,
 *   retryAt?: Date | null,
 * }} AttachmentMutationOptions
 */

/**
 * @typedef {TransactionOptions & {
 *   ownerId?: string,
 *   jobGeneration?: number,
 *   payloadHash?: string,
 * }} SheetSyncJobOptions
 */

/**
 * @typedef {TransactionOptions & {
 *   ownerRunId?: string,
 * }} InboundLeaseOptions
 */

export {};