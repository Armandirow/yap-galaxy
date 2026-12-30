import type { ErrorCode } from '../../shared/types.ts';

export const ERROR_TEXT: Record<ErrorCode | 'rate_limited', string> = {
  no_star: 'No star there',
  no_link: 'That link is gone',
  same_star: 'Pick a second star',
  locked: 'Unlock that star first',
  too_far: 'Too far from your stars',
  unlinked: 'Link it to earn',
  exists: 'Already linked',
  too_long: 'Too far apart',
  blocked: 'A star is in the way',
  crosses: 'Would cross a link',
  inside: 'That space is already a structure',
  locked_inside: 'Open every star inside first',
  poor: 'Not enough Starlight',
  not_yours: 'Only its weaver can unravel that',
  no_structure: 'That structure is gone',
  no_slot: 'No free slot',
  maxed: 'Fully upgraded',
  not_ready: 'Not ready yet',
  stale: 'The sky was reborn',
  rate_limited: 'Slow down a little',
};
