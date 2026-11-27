import { screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DownloadApp } from './DownloadApp'
import * as client from '../api/client'
import { renderWithProviders, t } from '../test/utils'

const APP: client.AndroidApp = {
  version: '1.0.1',
  size: 58_510_000,
  sha256: 'ab'.repeat(32),
  publishedAt: '2026-11-27T08:00:00.000Z',
  url: 'https://aman.example/download/aman.apk',
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('DownloadApp', () => {
  it('links to the APK and shows its version, size and checksum', async () => {
    vi.spyOn(client, 'getAndroidApp').mockResolvedValue(APP)
    renderWithProviders(<DownloadApp />)

    const link = await screen.findByRole('link', { name: t('appDownload') })
    expect(link).toHaveAttribute('href', APP.url)
    expect(link).toHaveAttribute('download')
    expect(screen.getByText('1.0.1')).toBeInTheDocument()
    expect(screen.getByText('55.8')).toBeInTheDocument()
    expect(screen.getByText(APP.sha256)).toBeInTheDocument()
  })

  it('says the app is not published yet instead of showing an error', async () => {
    vi.spyOn(client, 'getAndroidApp').mockResolvedValue(null)
    renderWithProviders(<DownloadApp />)

    expect(await screen.findByText(t('appNotPublished'))).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: t('appDownload') })).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('always shows the install steps and the iPhone note', async () => {
    vi.spyOn(client, 'getAndroidApp').mockResolvedValue(null)
    renderWithProviders(<DownloadApp />)

    expect(await screen.findByText(t('appStep3'))).toBeInTheDocument()
    expect(screen.getByText(t('appIosText'))).toBeInTheDocument()
  })
})
