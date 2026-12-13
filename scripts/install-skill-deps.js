#!/usr/bin/env node
'use strict'

// Installs npm dependencies for skills that declare them.
//
// Looks for scripts/dependencies.json in each skill directory (under ~/.claude/skills/ and
// ~/.agents/skills/). The JSON file is an npm `package.json`-compatible object with a "dependencies"
// key. Installs into the skill directory itself so the scripts can `require()` them.
//
// Safe to re-run; skips if all dependencies are already installed.

const { execFileSync } = require('child_process')
const fs = require('fs')
const path = require('path')

const TARGET_DIRS = [
  path.join(process.env.HOME, '.claude', 'skills'),
  path.join(process.env.HOME, '.agents', 'skills'),
]

for (const targetDir of TARGET_DIRS) {
  if (!fs.existsSync(targetDir)) continue

  const entries = fs.readdirSync(targetDir).filter((f) => fs.statSync(path.join(targetDir, f)).isDirectory())

  for (const skillName of entries) {
    const skillDir = path.join(targetDir, skillName)
    const depFile = path.join(skillDir, 'scripts', 'dependencies.json')

    if (!fs.existsSync(depFile)) continue

    try {
      const deps = JSON.parse(fs.readFileSync(depFile, 'utf8'))
      if (!deps.dependencies || Object.keys(deps.dependencies).length === 0) continue

      const pkgJsonPath = path.join(skillDir, 'package.json')
      const currentPkg = fs.existsSync(pkgJsonPath) ? JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8')) : {}

      // Merge dependencies so the package.json stays valid for future npm install runs
      const mergedDeps = { ...currentPkg.dependencies, ...deps.dependencies }
      fs.writeFileSync(
        pkgJsonPath,
        JSON.stringify({ ...currentPkg, dependencies: mergedDeps }, null, 2) + '\n',
      )

      const { stdout } = execFileSync('npm', ['ls', '--json'], {
        cwd: skillDir,
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'ignore'],
      })
      const installed = JSON.parse(stdout)
      if (installed && installed.dependencies) {
        console.log(`skip (deps already installed): ${skillName}`)
        continue
      }

      console.log(`installing npm deps for skill: ${skillName}`)
      execFileSync('npm', ['install'], { cwd: skillDir, stdio: 'inherit' })
    } catch (err) {
      console.error(`error installing deps for ${skillName}: ${err.message}`)
    }
  }
}
