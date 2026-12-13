/** The executable: runs the CLI with the real process environment. */
import { main } from './cli';

const write = (stream: NodeJS.WriteStream) => (text: string) => {
  stream.write(text);
};

process.exitCode = await main(process.argv.slice(2), {
  cwd: process.cwd(),
  now: new Date(),
  out: write(process.stdout),
  err: write(process.stderr),
});
