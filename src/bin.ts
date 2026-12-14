/** The executable: runs the CLI with the real process environment. */
import { main } from './cli';

// A reader that goes away (`offscope check --json | head -2`) makes writes fail with EPIPE.
// Nothing can be reported then – the output channel is gone – so such errors end the output
// quietly instead of crashing with a stack trace; the exit code stays the command's.
for (const stream of [process.stdout, process.stderr]) {
  stream.on('error', () => {
    // Ignored: see above.
  });
}

const write = (stream: NodeJS.WriteStream) => (text: string) => {
  if (!stream.destroyed) stream.write(text);
};

async function readStdin(): Promise<Uint8Array | null> {
  if (process.stdin.isTTY) return null;
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

process.exitCode = await main(process.argv.slice(2), {
  cwd: process.cwd(),
  now: new Date(),
  out: write(process.stdout),
  err: write(process.stderr),
  readStdin,
  script: process.argv[1],
});
