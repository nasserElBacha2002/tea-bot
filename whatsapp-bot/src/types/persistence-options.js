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

export {};