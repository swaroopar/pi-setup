'use strict'

const fs = require('fs')
const path = require('path')

function readJson(file, fallback) {
  if (fallback !== undefined && !fs.existsSync(file)) return fallback
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const stagingFile = `${file}.${process.pid}.tmp`
  fs.writeFileSync(stagingFile, JSON.stringify(value, null, 2) + '\n')
  fs.renameSync(stagingFile, file)
}

module.exports = { readJson, writeJson }
