const HEADER = Buffer.from([0xff, 0xff, 0xff, 0xff]);
const z = (text: string) => Buffer.from(`${text}\0`, 'utf8');

/** An info reply as DayZ sends it; `extra` is the optional tail (flag byte and its fields). */
export function infoReply(extra: Buffer = Buffer.alloc(0)): Buffer {
  return Buffer.concat([
    HEADER,
    Buffer.from([0x49, 17]),
    z('Namalsk Hardcore'),
    z('namalsk'),
    z('dayz'),
    z('DayZ'),
    Buffer.from([0x00, 0x00]), // app id
    Buffer.from([12, 60, 0]), // players, max players, bots
    Buffer.from(['d'.charCodeAt(0), 'w'.charCodeAt(0), 1, 1]), // type, environment, password, vac
    z('1.26.158'),
    extra,
  ]);
}
