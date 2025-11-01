

/**
 * Appends log messages to logs.txt.
 * HOW TO USE: You must add [Line][FILE NAME][Message] as a string for ln
 * then for message you should add a variable you want to log
 * @param ln - The name/category/line of who is logging
 * @param message - The message to log
 */
export const logger = (ln: string, message: string) => {
  const logLine = `${ln}: ${message}\n`;

  Deno.writeTextFileSync("./logs.txt", logLine, { append: true });
}
