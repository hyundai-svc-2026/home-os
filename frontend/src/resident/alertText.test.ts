import { describe, expect, it } from 'vitest'
import { splitPlaceMessage } from './alertText'

describe('splitPlaceMessage', () => {
  it('turns the first sentence into a polite title and keeps the rest below', () => {
    expect(splitPlaceMessage('오늘 지하 2층 C구역은 주차할 수 없습니다. B구역을 이용하세요.')).toEqual({
      title: '오늘 지하 2층 C구역은 주차할 수 없어요',
      sub: 'B구역을 이용하세요',
    })
    expect(splitPlaceMessage('경비실에 택배가 보관되어 있습니다. 올라가기 전에 들르세요.')).toEqual({
      title: '경비실에 택배가 보관되어 있어요',
      sub: '올라가기 전에 들르세요',
    })
  })

  it('leaves a single sentence without a second line', () => {
    expect(splitPlaceMessage('B구역을 이용하세요.')).toEqual({ title: 'B구역을 이용하세요', sub: null })
  })
})
