/** The executable: runs the CLI with the real process environment. */
import { main } from './cli';

const write = (stream: NodeJS.WriteStream) => (text: string) => {
  stream.write(text);
};

async function readStdin(): Promise<string | null> {
  if (process.stdin.isTTY) return null;
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

process.exitCode = await main(process.argv.slice(2), {
  cwd: process.cwd(),
  now: new Date(),
  out: write(process.stdout),
  err: write(process.stderr),
  readStdin,
});
