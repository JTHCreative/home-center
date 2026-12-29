import {
  BagIcon,
  BatteryIcon,
  BookIcon,
  BoxIcon,
  BulbIcon,
  CarIcon,
  CoffeeIcon,
  DumbbellIcon,
  GamepadIcon,
  GiftIcon,
  HeartIcon,
  HomeIcon,
  MealIcon,
  MusicIcon,
  PlaneIcon,
  PlayIcon,
  StarIcon,
  WrenchIcon,
} from '../components/Icons.jsx'

// Pickable icons for gift cards and items, keyed by the id stored on each one.
export const INVENTORY_ICONS = {
  gift: GiftIcon,
  box: BoxIcon,
  bag: BagIcon,
  coffee: CoffeeIcon,
  meal: MealIcon,
  car: CarIcon,
  plane: PlaneIcon,
  home: HomeIcon,
  play: PlayIcon,
  game: GamepadIcon,
  music: MusicIcon,
  book: BookIcon,
  dumbbell: DumbbellIcon,
  heart: HeartIcon,
  star: StarIcon,
  battery: BatteryIcon,
  bulb: BulbIcon,
  wrench: WrenchIcon,
}

// Distinct non-empty values of a text field (group, location), alphabetical.
export const distinct = (list, key) =>
  [...new Set(list.map((x) => x[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b))

// Trim typed text, reusing an existing entry's spelling when only the case
// differs, so "food" joins "Food" instead of starting a second group.
export const matchExisting = (text, existing) => {
  const t = (text || '').trim()
  return existing.find((e) => e.toLowerCase() === t.toLowerCase()) ?? t
}
