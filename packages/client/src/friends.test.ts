import { describe, expect, it } from 'vitest';
import { friendRow, friendsByRoom, hereText, onlineCount, parseFriends, requestResultText, type Friend } from './friends';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';
const room = (id = 'bay-2', players = 4) => ({ id, name: 'Bay 2', mode: 'free', players, capacity: 10 });

describe('friends list', () => {
  it('reads the server\'s list, leaving out anything malformed', () => {
    const state = parseFriends({
      friends: [
        { id: A, username: 'Ana', presence: 'playing', room: room() },
        { id: B, username: 'Bo<script>', presence: 'menu' },
        { id: 'nope', username: 'Cy', presence: 'menu' },
        { id: C, username: 'Cyan', presence: 'playing', room: { id: '../x', name: 'x', mode: 'free', players: 1, capacity: 10 } },
      ],
      incoming: [{ id: B, username: 'Bobo', at: 1 }],
      outgoing: 'junk',
      invites: [{ from: A, username: 'Ana', room: room(), at: 5 }, { from: A, username: 'Ana', room: { ...room(), mode: 'chess' } }],
      blocked: [],
    });
    expect(state?.friends).toEqual([
      { id: A, username: 'Ana', presence: 'playing', room: room() },
      // Playing somewhere this build can't name reads as offline rather than a broken row.
      { id: C, username: 'Cyan', presence: 'offline' },
    ]);
    expect(state?.incoming).toEqual([{ id: B, username: 'Bobo' }]);
    expect(state?.outgoing).toEqual([]);
    expect(state?.invites).toEqual([{ from: A, username: 'Ana', room: room(), at: 5 }]);
    expect(parseFriends(null)).toBeNull();
    expect(parseFriends({ friends: 'x' })).toBeNull();
  });

  it('offers Join for a friend in a room with space, Full when it has none, and nothing for one in yours', () => {
    const f: Friend = { id: A, username: 'Ana', presence: 'playing', room: room('bay-2', 4) as Friend['room'] & object };
    expect(friendRow(f)).toEqual({ status: 'Bay 2 · Free Roam · 4/10', join: 'join' });
    expect(friendRow({ ...f, room: { ...f.room!, players: 10 } }).join).toBe('full');
    expect(friendRow(f, 'bay-2')).toEqual({ status: 'In your room', join: 'none' });
    expect(friendRow({ id: A, username: 'Ana', presence: 'menu' })).toEqual({ status: 'In the menu', join: 'none' });
    expect(friendRow({ id: A, username: 'Ana', presence: 'offline' }).status).toBe('Offline');
  });

  it('counts friends online and says who is in each room', () => {
    const state = parseFriends({ friends: [
      { id: A, username: 'Ana', presence: 'playing', room: room() },
      { id: B, username: 'Bobo', presence: 'playing', room: room() },
      { id: C, username: 'Cyan', presence: 'offline' },
    ] });
    expect(onlineCount(state)).toBe(2);
    expect(friendsByRoom(state).get('bay-2')).toEqual(['Ana', 'Bobo']);
    expect(hereText(['Ana'])).toBe('Ana is here');
    expect(hereText(['Ana', 'Bobo'])).toBe('Ana and Bobo are here');
    expect(hereText(['Ana', 'Bobo', 'Cyan'])).toBe('Ana and 2 friends are here');
    expect(requestResultText('friends', 'Ana')).toBe('You and Ana are friends now.');
    expect(requestResultText('requested', 'Ana')).toBe('Request sent to Ana.');
  });
});
