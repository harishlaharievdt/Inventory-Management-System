import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcrypt';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { pool, withTransaction } from './pool.js';

const __filename = fileURLToPath(import.meta.url);
const SALT_ROUNDS = 10;

interface SeedProduct {
  product_id: string;
  name: string;
  sku: string;
  description: string;
  unit: string;
}

const SAMPLE_PRODUCTS: readonly SeedProduct[] = [
  {
    product_id: 'PRD001',
    name: 'Industrial Wireless Barcode Scanner',
    sku: 'SKU-SCAN-001',
    description: '2D handheld Bluetooth barcode scanner for warehouse operations',
    unit: 'pcs',
  },
  {
    product_id: 'PRD002',
    name: 'Thermal Shipping Labels Roll',
    sku: 'SKU-LBL-002',
    description: '4x6 inch direct thermal adhesive labels (500 labels per roll)',
    unit: 'roll',
  },
  {
    product_id: 'PRD003',
    name: 'Heavy Duty Packaging Tape',
    sku: 'SKU-TAPE-003',
    description: 'High-tensile BOPP carton sealing tape 48mm x 100m',
    unit: 'roll',
  },
  {
    product_id: 'PRD004',
    name: 'Corrugated Shipping Box Medium',
    sku: 'SKU-BOX-004',
    description: '5-ply double wall corrugated carton 16x12x10 inch',
    unit: 'pcs',
  },
  {
    product_id: 'PRD005',
    name: 'RFID Pallet Tracking Tag',
    sku: 'SKU-RFID-005',
    description: 'UHF Gen2 passive RFID tag for warehouse pallet tracking',
    unit: 'pcs',
  },
];

export async function runSeed(): Promise<void> {
  if (!env.SEED_DEMO_USERNAME || env.SEED_DEMO_PASSWORD.length < 8) {
    throw new Error(
      'SEED_DEMO_USERNAME and SEED_DEMO_PASSWORD (min 8 chars) must be configured in environment variables'
    );
  }

  const demoUsername = env.SEED_DEMO_USERNAME;
  const demoPasswordHash = await bcrypt.hash(env.SEED_DEMO_PASSWORD, SALT_ROUNDS);

  await withTransaction(async (client) => {
    await client.query(
      `
      INSERT INTO users (username, password_hash)
      VALUES ($1, $2)
      ON CONFLICT (username) DO NOTHING
      `,
      [demoUsername, demoPasswordHash]
    );

    for (const product of SAMPLE_PRODUCTS) {
      await client.query(
        `
        INSERT INTO products (product_id, name, sku, description, unit, is_active)
        VALUES ($1, $2, $3, $4, $5, TRUE)
        ON CONFLICT (product_id) DO NOTHING
        `,
        [product.product_id, product.name, product.sku, product.description, product.unit]
      );
    }
  });
}

const isCliEntry = process.argv[1] && path.resolve(process.argv[1]) === __filename;

if (isCliEntry) {
  runSeed()
    .then(async () => {
      logger.info(
        { demoUsername: env.SEED_DEMO_USERNAME, productsCount: SAMPLE_PRODUCTS.length },
        'Database seed completed successfully'
      );
      await pool.end();
    })
    .catch(async (err: unknown) => {
      logger.error({ err }, 'Database seed failed');
      await pool.end();
      process.exit(1);
    });
}
