import crypto from 'node:crypto';
import { Decimal } from 'decimal.js';
import { z } from 'zod';
import type { InventoryKafkaEvent } from './event.types.js';

const positiveIntegerSchema = z
  .number()
  .int('quantity must be a whole number')
  .positive('quantity must be greater than 0')
  .refine((val) => Number.isSafeInteger(val), {
    error: 'quantity must be a safe integer',
  });

const decimalPriceSchema = z
  .union([
    z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,4})?$/, 'unit_price must be a non-negative decimal'),
    z.number().nonnegative('unit_price must be >= 0'),
  ])
  .transform((value) => {
    const dec = new Decimal(value);
    if (dec.isNaN() || !dec.isFinite() || dec.isNegative()) {
      throw new Error('Invalid unit_price');
    }
    return dec.toFixed(4);
  });

const baseEventFields = {
  event_id: z
    .uuid('event_id must be a valid UUID')
    .optional()
    .default(() => crypto.randomUUID()),
  event_version: z.literal(1).optional().default(1),
  product_id: z.string().trim().min(1, 'product_id is required').max(64),
  quantity: positiveIntegerSchema,
  timestamp: z.iso.datetime({ offset: true }),
};

export const purchaseEventSchema = z.object({
  ...baseEventFields,
  event_type: z.literal('purchase'),
  unit_price: decimalPriceSchema,
});

export const saleEventSchema = z.object({
  ...baseEventFields,
  event_type: z.literal('sale'),
});

export const inventoryEventSchema = z.discriminatedUnion('event_type', [
  purchaseEventSchema,
  saleEventSchema,
]);

export class InvalidKafkaEventError extends Error {
  public readonly code: string;

  constructor(message: string, code = 'INVALID_KAFKA_EVENT') {
    super(message);
    this.name = 'InvalidKafkaEventError';
    this.code = code;
  }
}

export function buildDeterministicEventId(
  topic: string,
  partition: number,
  offset: string
): string {
  const hash = crypto
    .createHash('sha256')
    .update(`${topic}:${String(partition)}:${offset}`)
    .digest('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

export function parseInventoryEvent(
  rawValue: Buffer | string | null,
  options?: { fallbackEventId?: string }
): InventoryKafkaEvent {
  if (rawValue === null) {
    throw new InvalidKafkaEventError('Kafka message value is empty', 'EMPTY_MESSAGE_VALUE');
  }

  const rawText = Buffer.isBuffer(rawValue) ? rawValue.toString('utf8') : rawValue;

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    throw new InvalidKafkaEventError('Kafka message value is not valid JSON', 'INVALID_JSON');
  }

  const candidate =
    options?.fallbackEventId &&
    typeof parsedJson === 'object' &&
    parsedJson !== null &&
    !Array.isArray(parsedJson) &&
    !('event_id' in parsedJson)
      ? { ...parsedJson, event_id: options.fallbackEventId }
      : parsedJson;

  const validated = inventoryEventSchema.safeParse(candidate);
  if (!validated.success) {
    const details = validated.error.issues
      .map((issue) => `${issue.path.join('.') || 'event'}: ${issue.message}`)
      .join('; ');
    throw new InvalidKafkaEventError(
      `Event contract validation failed: ${details}`,
      'SCHEMA_VALIDATION_FAILED'
    );
  }

  return validated.data;
}
