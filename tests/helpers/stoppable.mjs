/**
 * Loaded first by every script that a test starts. Windows has no gentle way to stop another program, so the
 * test sends a message instead, and here it becomes the signal that the script would get elsewhere.
 */
process.on('message', message => {
  if (message === 'stop' && !process.emit('SIGTERM')) process.exit()
})
// Listening must not keep a script alive that has nothing left to do.
process.channel.unref()

// Nobody hears this from a script that process.exit has cut off.
process.once('beforeExit', () => console.log('(ended by itself)'))
