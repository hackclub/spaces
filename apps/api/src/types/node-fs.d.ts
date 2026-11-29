import 'node:fs';

declare module 'node:fs' {
  // Node returns UTF-8 file names when no encoding is requested. The bundled
  // overloads lose that distinction when `recursive` is set without an
  // explicit encoding, so keep the default string overload available.
  export function readdirSync(
    path: PathLike,
    options: {
      encoding?: undefined;
      withFileTypes?: false | undefined;
      recursive?: boolean | undefined;
    },
  ): string[];
}
