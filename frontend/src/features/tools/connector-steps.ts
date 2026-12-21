export const CONNECTOR_STEPS = [
  {name: 'Tool', title: 'Name the tool', help: 'Give the tool a short name and say when the assistant should use it. The assistant reads both to decide whether to call it.'},
  {name: 'Request', title: 'Where to send it', help: 'Copy the method, address and key from the service’s API documentation.'},
  {name: 'Parameters', title: 'What to ask the user for', help: 'Add one parameter for each value the service needs, such as name and email. The assistant fills them from the user’s message.'},
  {name: 'Response', title: 'What the assistant may read', help: 'List the fields of the answer the assistant may see. Everything else is dropped.'},
];
