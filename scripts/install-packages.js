#!/usr/bin/env node
'use strict'

const { execFileSync } = require('child_process')
const path = require('path')
const { readJson } = require('./lib/json-file.js')
const { sourceOf, isRemoteSource } = require('./lib/package-source.js')

const DECLARED_SETTINGS_PATH = path.join(__dirname, '..', 'machine-config', 'home', '.pi', 'agent', 'settings.json')

function installedSources() {
  const output = execFileSync('pi', ['list'], { encoding: 'utf8' })
  return new Set(
    output
      .split('\n')
      .map((line) => line.match(/^\s{2}(npm:|git:)\S+/)?.[0]?.trim())
      .filter(Boolean)
  )
}

const installed = installedSources()
const declaredSources = readJson(DECLARED_SETTINGS_PATH).packages.map(sourceOf).filter(isRemoteSource)

for (const source of declaredSources) {
  if (installed.has(source)) {
    console.log(`skip (already installed): ${source}`)
    continue
  }
  console.log(`installing: ${source}`)
  execFileSync('pi', ['install', source], { stdio: 'inherit' })
}
