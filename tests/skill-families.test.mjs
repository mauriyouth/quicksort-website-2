import { test } from 'node:test';
import assert from 'node:assert/strict';
import { familyOf, groupSkills, keptChoices, sameChoices } from '../apps/admin/src/hr/skillFamilies.ts';

const grouped = (skills, choices) => Object.fromEntries(groupSkills(skills, choices).map(group => [group.label, group.skills]));

test("a consultant's skills fall into the families of the Quicksort CV", () => {
  // Amadou Ngam's skills, as on his Quicksort consultant CV and its projects.
  const skills = ['Agentic AI', 'multi-agent systems', 'LLMs', 'RAG', 'Transformers', 'Hugging Face', 'Python', 'SQL', 'Git', 'PHP', 'JavaScript', 'React', 'Docker', 'Kubernetes', 'NoSQL', 'PostgreSQL', 'Oracle', 'Google ADK', 'MCP', 'PyTorch', 'PEFT', 'Hadoop', 'Hive', 'Oracle Data Integrator', 'AWS', 'Jira', 'Confluence', 'Wolof NLP research'];
  assert.deepEqual(grouped(skills), {
    'Data and AI': ['Agentic AI', 'multi-agent systems', 'LLMs', 'RAG', 'Transformers', 'Hugging Face', 'Google ADK', 'MCP', 'PyTorch', 'PEFT'],
    'Data engineering': ['Hadoop', 'Hive', 'Oracle Data Integrator'],
    Programming: ['Python', 'SQL', 'Git', 'PHP', 'JavaScript', 'React'],
    'Cloud and DevOps': ['Docker', 'Kubernetes', 'AWS'],
    Databases: ['NoSQL', 'PostgreSQL', 'Oracle'],
    'Methods and tools': ['Jira', 'Confluence'],
    Other: ['Wolof NLP research'],
  });
});

test("HR's choice overrides the catalogue, and only real overrides are kept", () => {
  const choices = { 'wolof nlp research': 'data_ai', git: 'methods_tools', python: 'programming', removed: 'data_ai', sql: 'not-a-family' };
  assert.equal(familyOf('Wolof NLP research', choices), 'data_ai');
  assert.equal(familyOf('GIT', choices), 'methods_tools');
  assert.equal(familyOf('SQL', choices), 'programming');
  // Python matches the catalogue, "removed" left the list, the bad key is dropped.
  assert.deepEqual(keptChoices(['Python', 'Git', 'Wolof NLP research', 'SQL'], choices), { git: 'methods_tools', 'wolof nlp research': 'data_ai' });
  assert.ok(sameChoices({ a: '1', b: '2' }, { b: '2', a: '1' }));
  assert.ok(!sameChoices({ a: '1' }, {}));
});
