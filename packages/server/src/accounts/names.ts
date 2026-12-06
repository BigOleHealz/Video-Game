import { englishDataset, englishRecommendedTransformers, RegExpMatcher } from 'obscenity';
import { usernameShapeProblem } from '@game/shared';

/** Names nobody gets: they would pass for staff, the game or the system. Matched ignoring case and underscores. */
const RESERVED = ['admin', 'administrator', 'owner', 'moderator', 'mod', 'staff', 'support', 'system', 'server', 'official', 'root', 'null', 'undefined', 'anonymous', 'guest', 'player', 'police', 'cop', 'help', 'claude', 'anthropic', 'everyone', 'here', 'dev', 'developer'];
/** Pieces that can't appear anywhere in a name ("xAdminx", "Real_Moderator"). */
const RESERVED_PARTS = ['admin', 'moderator', 'official', 'staff', 'owner'];

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't' };

let matcher: RegExpMatcher | null = null;

/** Why the server won't take `name` as a username, in words for the player, or null when it's fine. */
export function usernameProblem(name: string): string | null {
  const shape = usernameShapeProblem(name);
  if (shape) return shape;
  const plain = name.toLowerCase().replace(/_/g, '');
  // Digits standing in for letters ("Adm1n", "0wner", "M0d3rator") read as the reserved word they spell.
  const read = plain.replace(/[013457]/g, (d) => LEET[d]!);
  if ([plain, read].some((n) => RESERVED.includes(n) || RESERVED_PARTS.some((part) => n.includes(part)))) return 'That name is reserved';
  matcher ??= new RegExpMatcher({ ...englishDataset.build(), ...englishRecommendedTransformers });
  // Underscores split words for the filter ("bad_word" reads as "bad word").
  if (matcher.hasMatch(name.replace(/_/g, ' ')) || matcher.hasMatch(name)) return 'Pick a different name';
  return null;
}
