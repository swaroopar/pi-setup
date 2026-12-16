'use strict'

const fs = require('fs')
const path = require('path')
const { readJson, writeJson } = require('./json-file.js')
const { sourceOf, isSamePackage } = require('./package-source.js')

const HOME_PLACEHOLDER = '{{HOME}}'
const PACKAGE_DIR_PATTERN = /^(\.pi\/agent\/npm\/node_modules\/[^/]+)\//
const PRIVATE_FILE_MODE = 0o600

const isPlainObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)

function mergeDeclared(existing, declared) {
  if (!isPlainObject(existing) || !isPlainObject(declared)) return declared
  const merged = { ...existing }
  for (const [key, value] of Object.entries(declared)) merged[key] = mergeDeclared(existing[key], value)
  return merged
}

function listFiles(directory, prefix = '') {
  if (!fs.existsSync(directory)) return []
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const relative = path.posix.join(prefix, entry.name)
    return entry.isDirectory() ? listFiles(path.join(directory, entry.name), relative) : [relative]
  })
}

function syncText(target, text, report, mode) {
  if (fs.existsSync(target) && fs.readFileSync(target, 'utf8') === text) return
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, text, mode === undefined ? undefined : { mode })
  report.written.push(target)
}

function syncJson(target, declared, report) {
  const existing = readJson(target, {})
  const merged = mergeDeclared(existing, declared)
  if (JSON.stringify(merged) === JSON.stringify(existing)) return
  writeJson(target, merged)
  report.written.push(target)
}

function syncDeclaredFiles({ declaredDirectory, home, report }) {
  for (const relative of listFiles(declaredDirectory)) {
    const packageDirectory = relative.match(PACKAGE_DIR_PATTERN)?.[1]
    if (packageDirectory && !fs.existsSync(path.join(home, packageDirectory))) {
      report.warnings.push(`skipped ${relative}: ${packageDirectory} is not installed`)
      continue
    }
    const text = fs.readFileSync(path.join(declaredDirectory, relative), 'utf8').replaceAll(HOME_PLACEHOLDER, home)
    const target = path.join(home, relative)
    if (relative.endsWith('.json')) syncJson(target, JSON.parse(text), report)
    else syncText(target, text, report)
  }
}

function syncTextPatches({ patches, home, report }) {
  for (const { file, find, replace } of patches) {
    const target = path.join(home, file)
    if (!fs.existsSync(target)) {
      report.warnings.push(`skipped patch of ${file}: file not found`)
      continue
    }
    const text = fs.readFileSync(target, 'utf8')
    if (text.includes(replace)) continue
    if (!text.includes(find)) {
      report.warnings.push(`patch of ${file} not applied: "${find}" not found`)
      continue
    }
    fs.writeFileSync(target, text.replace(find, () => replace))
    report.written.push(target)
  }
}

function syncModelsOverlay({ home, report }) {
  const overlay = path.join(home, '.pi-setup.local', 'models.json')
  const target = path.join(home, '.pi', 'agent', 'models.json')
  if (fs.existsSync(overlay)) {
    syncText(target, fs.readFileSync(overlay, 'utf8'), report, PRIVATE_FILE_MODE)
    fs.chmodSync(target, PRIVATE_FILE_MODE)
  } else if (!fs.existsSync(target)) report.warnings.push(`no models.json: put yours at ${overlay} and re-run`)
}

function syncFork({ fork, home, runCommand, report }) {
  const directory = path.join(home, fork.directory)
  try {
    if (!fs.existsSync(path.join(directory, '.git'))) {
      fs.mkdirSync(path.dirname(directory), { recursive: true })
      runCommand('git', ['clone', '--branch', fork.branch, fork.url, directory])
    } else if (runCommand('git', ['-C', directory, 'status', '--porcelain']).trim() !== '') {
      report.warnings.push(`${directory} has local changes: skipped update and build`)
      return true
    } else {
      runCommand('git', ['-C', directory, 'fetch', 'origin'])
      runCommand('git', ['-C', directory, 'checkout', '--detach', `origin/${fork.branch}`])
    }
    runCommand('npm', ['install'], { cwd: directory })
    runCommand('npm', ['run', 'build'], { cwd: directory })
    return true
  } catch (error) {
    report.warnings.push(`${fork.name}: ${error.message}`)
    return false
  }
}

function ensurePackageEntry({ settingsFile, fork, report }) {
  const settings = readJson(settingsFile, {})
  const packages = settings.packages ?? []
  const replacedIndex = packages.findIndex((entry) => isSamePackage(sourceOf(entry), fork.replaces))
  const alreadyListed = packages.some((entry) => sourceOf(entry) === fork.packageEntry)
  const next = packages.filter((entry) => !isSamePackage(sourceOf(entry), fork.replaces))
  if (!alreadyListed) next.splice(replacedIndex === -1 ? next.length : replacedIndex, 0, fork.packageEntry)
  if (JSON.stringify(next) === JSON.stringify(packages)) return
  writeJson(settingsFile, { ...settings, packages: next })
  report.written.push(settingsFile)
}

function syncRetiredPackages({ retired, settingsFile, report }) {
  if (retired.length === 0 || !fs.existsSync(settingsFile)) return
  const settings = readJson(settingsFile, {})
  const packages = settings.packages ?? []
  const next = packages.filter((entry) => !retired.some((source) => isSamePackage(sourceOf(entry), source)))
  if (next.length === packages.length) return
  writeJson(settingsFile, { ...settings, packages: next })
  report.written.push(settingsFile)
}

function syncMachineConfig({ home, repoRoot, runCommand }) {
  const report = { written: [], warnings: [] }
  const configRoot = path.join(repoRoot, 'machine-config')
  syncDeclaredFiles({ declaredDirectory: path.join(configRoot, 'home'), home, report })
  syncTextPatches({ patches: readJson(path.join(configRoot, 'patches.json'), []), home, report })
  syncModelsOverlay({ home, report })
  const settingsFile = path.join(home, '.pi', 'agent', 'settings.json')
  const retired = readJson(path.join(configRoot, 'retired-packages.json'), [])
  syncRetiredPackages({ retired, settingsFile, report })
  for (const fork of readJson(path.join(configRoot, 'forks.json'), [])) {
    if (syncFork({ fork, home, runCommand, report })) ensurePackageEntry({ settingsFile, fork, report })
  }
  return { written: [...new Set(report.written)], warnings: report.warnings }
}

module.exports = { syncMachineConfig }
