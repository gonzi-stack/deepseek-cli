#!/usr/bin/env node
import { runApp } from '../src/app.mjs';

runApp(process.argv.slice(2)).catch((err) => {
  console.error('\x1b[31m[deepseek-cli error]\x1b[0m', err?.message || err);
  process.exit(1);
});
