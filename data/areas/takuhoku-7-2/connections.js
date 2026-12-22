// GSI edges from roads.json. Arms refer to junction.json, branches to the
// surveyed cuts in north-extension.json. Each connected edge runs into its cut.
export const connections = {
  code: '01102160702',
  north: [
    'gsi-141380439-43156857-141380500-43157239',
    'gsi-141380500-43157239-141380560-43157657',
    'gsi-141380560-43157657-141380613-43158042',
    'gsi-141380613-43158042-141380679-43158441',
  ],
  connectors: [
    'gsi-141380400-43156661-141380439-43156857',
    'gsi-141380439-43156857-141380682-43156835',
  ],
  arms: [{ roadId: 'gsi-141378964-43157003-141380439-43156857', index: 3 }],
  branches: [
    { roadId: 'gsi-141379969-43157288-141380500-43157239', index: 0 },
    { roadId: 'gsi-141380101-43158092-141380613-43158042', index: 2 },
    { roadId: 'gsi-141380165-43158487-141380679-43158441', index: 3 },
  ],
}
