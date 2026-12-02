import { describe, expect, it } from 'vitest';
import type { Flow, FlowNode } from '../types/flow.types';
import { getNodeIssues } from './flowGraph.validation';

function flowWith(node: FlowNode, extra: FlowNode[] = []): Flow {
  return {
    id: 'f1',
    name: 'Issues',
    version: 'draft',
    status: 'draft',
    entryNode: node.id,
    fallbackNode: node.id,
    nodes: [node, ...extra],
  };
}

describe('getNodeIssues', () => {
  it('un nodo fin con salida solo avisa que no debería tenerla', () => {
    const node: FlowNode = { id: 'end', type: 'end', nextNode: 'otro' };
    const issues = getNodeIssues(flowWith(node), node);
    expect(issues.map((issue) => issue.code)).toEqual(['end_has_outgoing']);
  });

  it('una redirección sin destino pide el destino y, si no hay transiciones, también una salida', () => {
    const node: FlowNode = { id: 'go', type: 'redirect' };
    const issues = getNodeIssues(flowWith(node), node);
    expect(issues.map((issue) => issue.code)).toEqual(['no_outgoing', 'redirect_no_target']);
  });

  it('una redirección a un nodo inexistente marca el destino y el siguiente', () => {
    const node: FlowNode = { id: 'go', type: 'redirect', nextNode: 'missing' };
    const issues = getNodeIssues(flowWith(node), node);
    expect(issues.map((issue) => issue.code)).toEqual(['redirect_bad_target', 'next_bad']);
  });

  it('una captura sin variable avisa aunque ya tenga mensaje y destino', () => {
    const node: FlowNode = {
      id: 'ask',
      type: 'capture',
      message: '¿Tu nombre?',
      nextNode: 'done',
    };
    const done: FlowNode = { id: 'done', type: 'end' };
    const issues = getNodeIssues(flowWith(node, [done]), node);
    expect(issues.map((issue) => issue.code)).toEqual(['capture_no_var']);
  });
});
