import { describe, expect, it, vi } from 'vitest';
import { DemoIssueGateway, GitHubIssueGateway } from '../server/issueGateway.js';

describe('demo issue gateway', () => {
  it('creates one issue and can find the stable correlation marker', async () => {
    const gateway = new DemoIssueGateway();
    const draft = { correlationId: 'abc', title: 'A shaped bet', body: '<!-- pitch:abc -->\nBody' };
    const created = await gateway.createIssue(draft);
    const found = await gateway.findByCorrelationId('abc');

    expect(created.number).toBe(41);
    expect(found?.number).toBe(created.number);
    expect(gateway.mode).toBe('demo');
  });

  it('updates only the requested issue identity', async () => {
    const gateway = new DemoIssueGateway();
    const created = await gateway.createIssue({ correlationId: 'abc', title: 'First', body: '<!-- pitch:abc -->' });
    const updated = await gateway.updateIssue(created.number, { correlationId: 'abc', title: 'Revised', body: '<!-- pitch:abc -->\nRevised' });

    expect(updated.number).toBe(created.number);
    expect(updated.title).toBe('Revised');
    expect(updated.state).toBe('open');
  });
});

describe('GitHub issue gateway', () => {
  it('encodes owner and repo in every request path', async () => {
    const issue = { number: 7, title: 'Bet', body: '', state: 'open', updated_at: '2026-01-01' };
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
      Response.json(String(url).includes('?') ? [] : issue),
    );
    try {
      const gateway = new GitHubIssueGateway('test-token', 'team/name', 'repo?#');
      const draft = { correlationId: 'test', title: 'Bet', body: '' };
      await gateway.getIssue(7);
      await gateway.createIssue(draft);
      await gateway.updateIssue(7, draft);

      const base = 'https://api.github.com/repos/team%2Fname/repo%3F%23/issues';
      expect(fetchMock.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
        [base + '/7', undefined],
        [base + '?state=all&per_page=100&sort=updated', undefined],
        [base, 'POST'],
        [base + '/7', 'PATCH'],
      ]);
    } finally {
      fetchMock.mockRestore();
    }
  });
});
