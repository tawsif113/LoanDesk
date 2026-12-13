import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright'

test('a returned application can reach a final manager decision', async t => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(30000)
  const button = name => page.getByRole('button', { name, exact: true })
  const click = name => button(name).click()
  const visible = text => page.getByText(text, { exact: true }).first().waitFor()
  const applicant = 'Demo ' + crypto.randomUUID().slice(0, 8)
  let submissions = 0
  const paths = []
  page.on('request', req => {
    if (req.method() !== 'POST') return
    if (req.url().endsWith('/api/applications')) submissions++
    if (req.url().endsWith('/api/showcase')) {
      paths.push(req.postDataJSON())
      if (paths.at(-1).steps.length === 0) submissions++
    }
  })

  await page.goto(process.env.LOANDESK_URL || 'http://127.0.0.1:5173')
  await click('New application')
  await page.getByLabel('Applicant name').fill(applicant)
  await page.getByLabel('Loan purpose').fill('Equipment')
  await page.getByLabel('Amount (BDT)').fill('500001')
  await click('Switch to loan officer')
  await button('Submit application').waitFor()
  assert.equal(submissions, 0, 'Switching roles must not submit the form')
  await click('Submit application')
  await visible('Application submitted')
  assert.equal(submissions, 1)

  async function act(role, action, note) {
    await click('Switch to ' + role)
    assert.ok(await button(action).isDisabled(), 'A note is required')
    await page.getByLabel('Decision note').fill(note)
    await click(action)
    await visible(note)
  }
  await act('document analyst', 'Return for correction', 'Statement missing')
  await act('loan officer', 'Resubmit', 'Corrected the sample file')
  await act('document analyst', 'Verify documents', 'Complete for review')
  await act('credit reviewer', 'Approve', 'Escalate to manager')
  await act('branch manager', 'Approve', 'Signed off')
  await visible('Application closed · Approved')
  await click('Close')
  await page.reload()
  await page.setViewportSize({ width: 1366, height: 900 })
  await click('Decisions')
  await page.getByLabel('Search applications').fill(applicant)
  await page.getByText(applicant).click()
  await visible('Signed off')
  assert.equal(await page.locator('dialog li').count(), 6)
  if (await button('Reset demo').count()) {
    assert.equal(paths.length, 6)
    assert.ok(!JSON.stringify(paths).includes(applicant))
    assert.ok(!JSON.stringify(paths).includes('Signed off'))
    await click('Close')
    const second = await browser.newPage()
    await second.goto(page.url())
    await second.getByText('Adnan Karim').waitFor()
    assert.equal(await second.getByText(applicant).count(), 0)
    page.once('dialog', dialog => dialog.accept())
    await click('Reset demo')
    await page.getByText('Adnan Karim').waitFor()
    assert.equal(await page.getByText(applicant).count(), 0)
  }
})
