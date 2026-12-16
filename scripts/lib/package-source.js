'use strict'

const PACKAGE_IDENTITY_PATTERN = /^(npm:@?[^@]+|git:.+?)(?:@[^@/:]+)?$/

const sourceOf = (entry) => (typeof entry === 'string' ? entry : entry.source)
const isRemoteSource = (source) => /^(npm|git):/.test(source)
const packageIdentity = (source) => source.match(PACKAGE_IDENTITY_PATTERN)?.[1] ?? source
const isSamePackage = (source, other) => packageIdentity(source) === packageIdentity(other)

module.exports = { sourceOf, isRemoteSource, packageIdentity, isSamePackage }
