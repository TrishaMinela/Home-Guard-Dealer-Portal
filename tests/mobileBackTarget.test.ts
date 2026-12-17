import assert from 'node:assert/strict'
import test from 'node:test'
import { mobileBackTarget } from '../src/utils/mobileBackTarget.ts'

test('mobile return links follow the portal hierarchy, including direct entry', () => {
  const expected = {
    '/admin': null, '/dashboard/': null,
    '/leads': '/dashboard', '/leads/123': '/leads',
    '/company/branding': '/company', '/company/team': '/company',
    '/settings': '/dashboard', '/marketing': '/dashboard',
    '/admin/dealers/new': '/admin/dealers', '/admin/dealers/42/': '/admin/dealers',
    '/admin/dealers/42/branding': '/admin/dealers/42#setup-checklist',
    '/admin/dealers/42/company/edit': '/admin/dealers/42/company',
    '/admin/leads/123': '/admin/leads', '/admin/dealers': '/admin',
    '/admin/inventory/door-styles/123': '/admin/inventory/door-styles',
    '/admin/inventory/review': '/admin/inventory',
    '/admin/billing/access': '/admin', '/admin/branding-studio': '/admin',
  }
  for (const [path, target] of Object.entries(expected)) assert.equal(mobileBackTarget(path), target, path)
  assert.equal(mobileBackTarget('/admin/billing/access', true), '/admin/billing')
})
