/** Something the person at the keyboard can put right. Shown as plain text, without a stack trace. */
export class Problem extends Error {}

/** A command typed in a way it does not understand. Its usage is shown too. */
export class Misuse extends Problem {}
