import { englishDataset, englishRecommendedTransformers, RegExpMatcher } from 'obscenity';
import { usernameShapeProblem } from '@game/shared';

/** Names nobody gets: they would pass for staff, the game or the system. Matched ignoring case and underscores. */
const RESERVED = ['admin', 'administrator', 'owner', 'moderator', 'mod', 'staff', 'support', 'system', 'server', 'official', 'root', 'null', 'undefined', 'anonymous', 'guest', 'player', 'police', 'cop', 'help', 'claude', 'anthropic', 'everyone', 'here', 'dev', 'developer'];
/** Pieces that can't appear anywhere in a name ("xAdminx", "Real_Moderator"). */
const RESERVED_PARTS = ['admin', 'moderator', 'official', 'staff', 'owner'];

let matcher: RegExpMatcher | null = null;

/** Why the server won't take `name` as a username, in words for the player, or null when it's fine. */
export function usernameProblem(name: string): string | null {
  const shape = usernameShapeProblem(name);
  if (shape) return shape;
  const plain = name.toLowerCase().replace(/_/g, '');
  if (RESERVED.includes(plain) || RESERVED_PARTS.some((part) => plain.includes(part))) return 'That name is reserved';
  matcher ??= new RegExpMatcher({ ...englishDataset.build(), ...englishRecommendedTransformers });
  // Underscores split words for the filter ("bad_word" reads as "bad word").
  if (matcher.hasMatch(name.replace(/_/g, ' ')) || matcher.hasMatch(name)) return 'Pick a different name';
  return null;
}
