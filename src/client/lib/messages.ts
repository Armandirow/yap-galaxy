import type { ErrorCode } from '../../shared/types.ts';

export const ERROR_TEXT: Record<ErrorCode | 'rate_limited', string> = {
  no_star: 'No star there',
  no_link: 'That link is gone',
  same_star: 'Pick a second star',
  unlit: 'Light that star first',
  already_lit: 'Already lit',
  exists: 'Already linked',
  too_long: 'Too far apart',
  blocked: 'A star is in the way',
  crosses: 'Would cross a link',
  poor: 'Not enough Starlight',
  not_yours: 'Only its weaver can unravel that',
  maxed: 'Fully upgraded',
  not_ready: 'Not ready yet',
  no_comet: 'The comet has passed',
  no_vote: 'No vote is running',
  rate_limited: 'Slow down a little',
};
