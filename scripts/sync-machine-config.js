#!/usr/bin/env node
'use strict'

const { execFileSync } = require('child_process')
const os = require('os')
const path = require('path')
const { syncMachineConfig } = require('./lib/machine-config.js')

const runCommand = (command, args, options = {}) =>
  execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], ...options })

const { written, warnings } = syncMachineConfig({
  home: os.homedir(),
  repoRoot: path.join(__dirname, '..'),
  runCommand,
})
for (const file of written) console.log(`wrote ${file}`)
for (const warning of warnings) console.warn(`warning: ${warning}`)
