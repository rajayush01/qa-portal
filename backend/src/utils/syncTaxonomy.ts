/**
 * Brings an existing database in line with the admin-managed lists.
 * Safe to run any time; it also runs automatically on server start.
 * Usage: npm run sync-taxonomy
 */
import dotenv from 'dotenv';
dotenv.config();

import mongoose from 'mongoose';
import { connectDB } from '../config/db';
import { syncTaxonomy } from '../services/taxonomyService';

connectDB()
  .then(syncTaxonomy)
  .then(async () => {
    console.log('Taxonomy synced.');
    await mongoose.disconnect();
    process.exit(0);
  })
  .catch((err) => {
    console.error('Sync failed:', err);
    process.exit(1);
  });
