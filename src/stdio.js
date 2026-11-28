#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createServer, groups } from './server.js';

function usage() {
  return `Usage: astromei-tools-mcp [--tools ${groups.join('|')}]\nRepeat --tools to enable multiple groups. By default every group is enabled.`;
}

try {
  const { values } = parseArgs({
    options: { tools: { type: 'string', multiple: true }, help: { type: 'boolean' } },
  });
  if (values.help) {
    console.log(usage());
  } else {
    if (values.tools?.some((group) => !groups.includes(group))) throw new Error('Unknown tool group.');
    await createServer(values.tools).connect(new StdioServerTransport());
  }
} catch (error) {
  console.error(error.message);
  console.error(usage());
  process.exitCode = 1;
}
