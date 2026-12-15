/**
 * Skill families, as Quicksort consultant CVs group skills ("Data and AI",
 * "Programming", "Cloud and DevOps", "Databases"…). Skills stay one flat
 * list on the person; a built-in catalogue files known skills into a
 * family, and the person's `skill_families` keeps only the choices HR made
 * by hand ({ "<skill, lower case>": "<family key>" }). Unknown skills land
 * in "Other" until someone moves them.
 */
import { t } from '@quicksort/i18n';

export const SKILL_FAMILIES = [
  { key: 'data_ai', label: t('Data and AI') },
  { key: 'data_engineering', label: t('Data engineering') },
  { key: 'programming', label: t('Programming') },
  { key: 'cloud_devops', label: t('Cloud and DevOps') },
  { key: 'databases', label: t('Databases') },
  { key: 'methods_tools', label: t('Methods and tools') },
  { key: 'business', label: t('Business domains') },
  { key: 'other', label: t('Other||skill family') }
] as const;
export type SkillFamily = (typeof SKILL_FAMILIES)[number]['key'];
export type SkillFamilyChoices = Record<string, string>;
const FAMILY_KEYS = new Set<string>(SKILL_FAMILIES.map(family => family.key));

const CATALOGUE: Record<Exclude<SkillFamily, 'other'>, string[]> = {
  data_ai: [
    'ai', 'artificial intelligence', 'generative ai', 'genai', 'agentic ai', 'ai agents', 'agents', 'multi-agent systems', 'multi-agent', 'agentic ai workflow',
    'llm', 'llms', 'large language models', 'rag', 'retrieval-augmented generation', 'prompt engineering', 'fine-tuning', 'peft', 'lora', 'tool calling', 'function calling',
    'mcp', 'mcp server', 'model context protocol', 'google adk', 'adk', 'langchain', 'langgraph', 'llamaindex', 'crewai', 'autogen', 'openai', 'anthropic', 'claude', 'mistral', 'llama',
    'open-source models', 'hugging face', 'huggingface', 'transformers', 'nlp', 'natural language processing', 'computer vision', 'ocr', 'embeddings', 'vector search',
    'machine learning', 'ml', 'deep learning', 'data science', 'statistics', 'pytorch', 'tensorflow', 'keras', 'scikit-learn', 'sklearn', 'xgboost', 'lightgbm',
    'mlops', 'mlflow', 'vertex ai', 'sagemaker', 'azure ml', 'azure openai', 'bedrock', 'pandas', 'numpy', 'matplotlib', 'jupyter', 'time series', 'forecasting',
    'recommender systems', 'reinforcement learning', 'data visualization', 'power bi', 'tableau', 'looker', 'qlik', 'business intelligence', 'bi'
  ],
  data_engineering: [
    'data engineering', 'etl', 'elt', 'data pipelines', 'spark', 'pyspark', 'apache spark', 'hadoop', 'hive', 'hdfs', 'kafka', 'airflow', 'apache airflow', 'dbt',
    'databricks', 'snowflake', 'bigquery', 'redshift', 'synapse', 'azure data factory', 'data factory', 'informatica', 'talend', 'oracle data integrator', 'odi', 'ssis',
    'data warehouse', 'data lake', 'data modeling', 'data governance', 'data quality', 'flink', 'nifi', 'fivetran', 'dataiku', 'alteryx'
  ],
  programming: [
    'python', 'java', 'javascript', 'typescript', 'c', 'c++', 'c#', '.net', 'go', 'golang', 'rust', 'scala', 'kotlin', 'swift', 'php', 'ruby', 'r', 'matlab', 'bash', 'shell',
    'sql', 'pl/sql', 't-sql', 'react', 'angular', 'vue', 'vue.js', 'next.js', 'node.js', 'nodejs', 'express', 'django', 'flask', 'fastapi', 'spring', 'spring boot',
    'html', 'css', 'tailwind', 'graphql', 'rest', 'rest api', 'api', 'microservices', 'git', 'github', 'gitlab', 'unit testing', 'pytest', 'junit', 'cobol', 'vba'
  ],
  cloud_devops: [
    'cloud', 'aws', 'amazon web services', 'azure', 'microsoft azure', 'gcp', 'google cloud', 'google cloud platform', 'docker', 'kubernetes', 'k8s', 'openshift', 'helm',
    'terraform', 'ansible', 'ci/cd', 'jenkins', 'github actions', 'gitlab ci', 'devops', 'linux', 'unix', 'nginx', 'prometheus', 'grafana', 'datadog', 'serverless',
    'lambda', 'cloud run', 'vercel', 'argocd', 'sre'
  ],
  databases: [
    'databases', 'nosql', 'postgresql', 'postgres', 'mysql', 'mariadb', 'oracle', 'oracle database', 'sql server', 'microsoft sql server', 'mongodb', 'cassandra', 'redis',
    'elasticsearch', 'opensearch', 'neo4j', 'dynamodb', 'cosmos db', 'firestore', 'supabase', 'sqlite', 'pinecone', 'qdrant', 'weaviate', 'chroma', 'pgvector', 'milvus', 'teradata', 'db2'
  ],
  methods_tools: [
    'agile', 'scrum', 'safe', 'kanban', 'lean', 'jira', 'confluence', 'trello', 'notion', 'project management', 'product management', 'product owner', 'scrum master',
    'itil', 'prince2', 'pmp', 'uml', 'design thinking', 'tdd', 'devsecops', 'figma', 'ms project', 'excel', 'sharepoint', 'servicenow', 'change management', 'architecture',
    'solution architecture', 'enterprise architecture', 'togaf'
  ],
  business: [
    'finance', 'banking', 'corporate banking', 'credit', 'credit risk', 'risk management', 'covenants', 'compliance', 'kyc', 'aml', 'insurance', 'asset management',
    'capital markets', 'trading', 'payments', 'regulatory reporting', 'basel', 'ifrs', 'accounting', 'audit', 'retail', 'e-commerce', 'energy', 'telecom', 'healthcare',
    'public sector', 'supply chain', 'logistics', 'marketing', 'crm', 'salesforce', 'sap', 'erp', 'hr'
  ]
};
const byName = new Map<string, SkillFamily>(Object.entries(CATALOGUE).flatMap(([family, names]) => names.map(name => [name, family as SkillFamily] as const)));

/** The comparison key for a skill: lower case, single spaces. */
export const skillKey = (skill: string) => skill.trim().toLowerCase().replace(/\s+/g, ' ');

/** The catalogue's family for a skill, "other" when it does not know it. */
export function catalogueFamily(skill: string): SkillFamily {
  const key = skillKey(skill);
  return byName.get(key) ?? byName.get(key.replace(/s$/, '')) ?? 'other';
}

/** The family a skill is shown in: HR's choice when there is one, else the catalogue's. */
export function familyOf(skill: string, choices: SkillFamilyChoices = {}): SkillFamily {
  const chosen = choices[skillKey(skill)];
  return chosen && FAMILY_KEYS.has(chosen) ? chosen as SkillFamily : catalogueFamily(skill);
}

/** Skills grouped by family, in the families' order, empty families left out. */
export function groupSkills(skills: string[], choices: SkillFamilyChoices = {}) {
  return SKILL_FAMILIES.map(family => ({ ...family, skills: skills.filter(skill => familyOf(skill, choices) === family.key) })).filter(group => group.skills.length > 0);
}

/**
 * HR's choices worth keeping: only skills still on the list, and only where
 * they differ from the catalogue (so catalogue updates still apply elsewhere).
 */
export function keptChoices(skills: string[], choices: SkillFamilyChoices): SkillFamilyChoices {
  return Object.fromEntries(skills.flatMap(skill => {
    const key = skillKey(skill);
    const chosen = choices[key];
    return chosen && FAMILY_KEYS.has(chosen) && chosen !== catalogueFamily(skill) ? [[key, chosen]] : [];
  }));
}

/** Same choices, ignoring key order. */
export const sameChoices = (a: SkillFamilyChoices, b: SkillFamilyChoices) => {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => a[key] === b[key]);
};
