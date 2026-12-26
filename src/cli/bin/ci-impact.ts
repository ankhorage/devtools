#!/usr/bin/env node

import { runCiImpact } from '../../ci-impact.js';
import { verifyExternalAcceptanceAsync } from '../../features/ci-impact/verifyExternalAcceptanceAsync.js';

const argv = process.argv.slice(2);
if (argv.length === 1 && argv[0] === 'verify-release') await verifyExternalAcceptanceAsync();
else runCiImpact(argv);
