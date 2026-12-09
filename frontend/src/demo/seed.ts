import seed from '../../../backend/app/mock_data/seed.json'

export type Place = { id: string; label: string; dong: string | null }

export const PLACES: Place[] = seed.places

export const SETTINGS = seed.settings

export function placeLabel(id: string | null | undefined): string | null {
  return PLACES.find((place) => place.id === id)?.label ?? null
}

export function entranceOf(dong: string): Place | undefined {
  return PLACES.find((place) => place.dong === dong)
}
