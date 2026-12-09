import noticesData from '../../../backend/app/mock_data/notices.json'
import type { NoticeSource } from '../api/types'

type FixtureNotice = {
  id: string
  source: NoticeSource
  original: string
  attachment?: { filename: string; mediaType: string }
}

const notices = new Map(
  (noticesData.notices as FixtureNotice[]).map((notice) => [notice.id, notice]),
)

const attachmentUrls = import.meta.glob<string>('../../../backend/app/mock_data/attachments/*', {
  query: '?url',
  import: 'default',
  eager: true,
})

function attachmentUrl(filename: string): string {
  const entry = Object.entries(attachmentUrls).find(([path]) => path.endsWith(`/${filename}`))
  if (!entry) throw new Error(`시연 첨부 파일이 없습니다: ${filename}`)
  return entry[1]
}

export function fixtureNotice(id: string): FixtureNotice {
  const notice = notices.get(id)
  if (!notice) throw new Error(`시연 공지가 없습니다: ${id}`)
  return notice
}

export async function fixtureContent(id: string): Promise<{ source: NoticeSource; content: string | File }> {
  const notice = fixtureNotice(id)
  if (!notice.attachment) return { source: notice.source, content: notice.original }
  const { filename, mediaType } = notice.attachment
  const response = await fetch(attachmentUrl(filename))
  if (!response.ok) throw new Error(`시연 첨부 파일을 불러오지 못했습니다: ${filename}`)
  return { source: notice.source, content: new File([await response.blob()], filename, { type: mediaType }) }
}
