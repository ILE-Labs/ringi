// What stands on the pages for the groups on this computer and is always the same: names of fields and buttons, and what
// each step is about. What the pages say when Ringi doesn't answer is in `../labels.ts`, and everything else comes finished
// from the program.

export const SETUP_LABELS = {
  // The first page.
  groups: "Your groups",
  none: "There's no group on this computer yet.",
  add: "Add a group",
  paste: "Paste the line you were sent",
  line: "Your line",
  lineHint: "Whoever has set up the group sends it to you. It starts with ringi1",
  join: "Join the group",

  // Adding a group, one step after the other.
  back: "Back",
  inNeuron: "It's in Neuron already",
  inNeuronAbout: "In Neuron, choose “Tools”, then “Multisig Addresses”, tick your group, and press the arrow that points down. Neuron saves a file. Open it here.",
  isNew: "It's a new one",
  isNewAbout: "Ask everybody who's going to sign for their address. Neuron shows it to them under “Receive”.",
  typeIn: "Type the addresses in",
  signers: "Who signs?",
  signersAbout: "Write whose address each one is. They find their own in Neuron under “Receive”, or in the “Address Book”.",
  name: "Name of the group",
  nameHint: "Everybody in it sees that.",
  person: "Person",
  personName: "Name",
  personAddress: "Address in Neuron",
  whoIsMe: "Which one is you?",
  isNobody: "None of them: I have no key",
  threshold: "How many of them have to sign",
  more: "One more person",
  less: "Take away",
  askers: "Who can ask without a key?",
  askersAbout: "They see everything and can ask for payments, but they can't sign. If there's nobody like that, just go on.",
  chat: "Where do you talk to each other?",
  chatAbout: "Ringi can write into your group's chat on Discord whose turn it is.",
  webhook: "Address of the webhook",
  webhookHint: "In Discord, under “Server Settings” and “Integrations”, press “Create Webhook”, then “Copy Webhook URL”. Whoever has this address can write there.",
  rare: "Rarely needed",
  numbers: "Their numbers in Discord",
  numbersAbout: "With somebody's number, the chat calls them when it's their turn. In Discord, switch on “Developer Mode” under “User Settings” and “Advanced”. Then click on them with the right button, and choose “Copy User ID”.",
  relays: "Relays",
  relaysHint: "Everything that you write to each other goes through them. They can't read it. Once the group is set up, they stay the same.",
  address: "The group's address",
  setUp: "Set the group up",

  // Who's in it.
  people: "Who's in the group",
  joining: "You're joining a group",
  copyLine: "Copy the line",
} as const;
