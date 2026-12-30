/** Types of zip.mjs, for the TypeScript tests that use it. */
export interface ZipEntry {
  name: string;
  isDirectory: boolean;
  /** Unpacked size in bytes. */
  size: number;
  /** The unpacked content; throws when the size or checksum does not match. */
  read(): Buffer;
}

export function crc32(buffer: Buffer): number;
export function readZip(buffer: Buffer): ZipEntry[];
