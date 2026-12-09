import { describe, expect, it } from 'vitest'
import { joinNames, withParticle } from './korean'

describe('korean', () => {
  it('picks the particle by the final consonant', () => {
    expect(withParticle('공유기', '은', '는')).toBe('공유기는')
    expect(withParticle('셋톱박스', '을', '를')).toBe('셋톱박스를')
    expect(withParticle('거실 콘센트 2', '은', '는')).toBe('거실 콘센트 2는')
    expect(withParticle('전기히터', '이', '가')).toBe('전기히터가')
    expect(withParticle('주차장', '이', '가')).toBe('주차장이')
  })

  it('joins device names', () => {
    expect(joinNames(['전기히터', '셋톱박스'])).toBe('전기히터와 셋톱박스')
    expect(joinNames(['공유기'])).toBe('공유기')
  })
})
