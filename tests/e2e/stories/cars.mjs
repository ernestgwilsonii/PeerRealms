/** Two people share a car on the central server. */
import { rideTogether } from '../together.mjs'

export default async function cars({ check, join }) {
  const dee = await join('Dee', 'realm:stunts')
  const ray = await join('Ray', 'realm:stunts')
  check('two players enter the Stunt Yard', (await dee.arrives('Stunt Yard')) && (await ray.arrives('Stunt Yard')))
  await rideTogether(check, dee, ray, 2)
  await dee.hold(['Space'], 1500)
  await ray.use()
  check('the passenger can get out once the car stands', (await ray.seat()) === -1)
}
