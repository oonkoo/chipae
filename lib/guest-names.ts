// Names for people who haven't made an account (ADR-0007). Guests pick from
// these by shuffling rather than typing, because a name can end up on a shared
// TV. Pure, with the RNG passed in.

const MOODS = [
  "Sneaky", "Lucky", "Sleepy", "Brave", "Cheeky", "Dizzy", "Fancy", "Gentle",
  "Happy", "Jolly", "Mighty", "Nimble", "Plucky", "Quiet", "Rapid", "Snappy",
  "Sunny", "Swift", "Tiny", "Witty", "Bouncy", "Clever", "Cosmic", "Golden",
] as const;

const ANIMALS = [
  "Otter", "Panda", "Fox", "Koala", "Tiger", "Penguin", "Badger", "Gecko",
  "Heron", "Lemur", "Moose", "Narwhal", "Owl", "Puffin", "Quokka", "Raccoon",
  "Seal", "Toucan", "Walrus", "Yak", "Beaver", "Camel", "Dolphin", "Hedgehog",
] as const;

const pick = <T>(list: readonly T[], random: () => number): T =>
  list[Math.floor(random() * list.length)];

/**
 * A display name and a unique-enough handle. Handles carry hyphens, which
 * `usernameSchema` doesn't allow, so a guest can never sit on a username
 * somebody wants to choose.
 */
export function guestName(random: () => number): {
  displayName: string;
  username: string;
} {
  const displayName = `${pick(MOODS, random)} ${pick(ANIMALS, random)}`;
  const tag = String(Math.floor(random() * 100_000)).padStart(5, "0");
  return {
    displayName,
    username: `${displayName.toLowerCase().replace(" ", "-")}-${tag}`,
  };
}
