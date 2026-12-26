/**
 * Text handling shared by the browser pipeline.
 *
 * This is a direct port of `src/cv_tailor/text.py`, extended with a skill
 * category on every lexicon entry so the report can group gaps by what they
 * are (a language, a database, a practice, a credential) instead of dumping
 * one flat list of keywords.
 */

export const STOP = new Set([
  "and", "the", "with", "for", "that", "from", "this", "you", "your", "our", "are", "will",
  "have", "has", "into", "using", "job", "role", "work", "years", "year", "skills", "required",
  "preferred", "need", "own", "skilled", "quality", "a", "an", "to", "of", "in", "on", "is",
  "be", "as", "or", "we", "at", "it", "by", "who", "what", "their", "they", "them", "team",
  "teams", "ability", "strong", "experience", "experienced", "including", "such", "etc", "plus",
  "must", "should", "can", "all", "any", "each", "other", "more", "most", "new", "over", "under",
  "per", "via", "within", "across", "about", "also", "will", "would", "well", "good", "great",
  "least", "help", "join", "looking", "candidate", "candidates", "applicants", "apply",
]);

const TOKEN = /[a-zA-Z][a-zA-Z0-9+#./-]{1,}/g;

const ALIASES: [string, string][] = [
  ["quality assurance", "qa"],
  ["continuous integration", "ci"],
  ["continuous delivery", "cd"],
  ["continuous deployment", "cd"],
  ["application programming interface", "api"],
];

export type SkillCategory =
  | "language"
  | "framework"
  | "data"
  | "cloud"
  | "tool"
  | "practice"
  | "domain"
  | "soft"
  | "credential";

export const CATEGORY_LABEL: Record<SkillCategory, string> = {
  language: "Languages",
  framework: "Frameworks and libraries",
  data: "Data and databases",
  cloud: "Cloud and infrastructure",
  tool: "Tools and platforms",
  practice: "Practices and methods",
  domain: "Domain knowledge",
  soft: "Working with people",
  credential: "Certifications and education",
};

export interface Skill {
  /** Canonical label shown in the report. */
  label: string;
  category: SkillCategory;
  /** Other spellings that mean the same thing. */
  aliases?: string[];
  /** Short or ambiguous tokens that only count with their real capitalisation. */
  risky?: boolean;
}

/**
 * A local skills lexicon. It is data, not a model: matching is a
 * word-boundary search, so the same word always produces the same result.
 */
export const SKILL_LEXICON: Skill[] = [
  // Languages
  { label: "Python", category: "language" },
  { label: "Java", category: "language", risky: true },
  { label: "JavaScript", category: "language", aliases: ["js"] },
  { label: "TypeScript", category: "language", aliases: ["ts"] },
  { label: "Go", category: "language", aliases: ["golang"], risky: true },
  { label: "Rust", category: "language" },
  { label: "C++", category: "language", aliases: ["cpp"] },
  { label: "C#", category: "language", aliases: ["csharp", ".net"] },
  { label: "Ruby", category: "language" },
  { label: "PHP", category: "language" },
  { label: "Swift", category: "language" },
  { label: "Kotlin", category: "language" },
  { label: "Scala", category: "language" },
  { label: "SQL", category: "language" },
  { label: "Bash", category: "language", aliases: ["shell scripting"] },
  { label: "HTML", category: "language" },
  { label: "CSS", category: "language" },

  // Frameworks and libraries
  { label: "React", category: "framework", aliases: ["react.js", "reactjs"] },
  { label: "Angular", category: "framework" },
  { label: "Vue", category: "framework", aliases: ["vue.js", "vuejs"] },
  { label: "Node.js", category: "framework", aliases: ["node", "nodejs"] },
  { label: "Django", category: "framework" },
  { label: "Flask", category: "framework" },
  { label: "FastAPI", category: "framework" },
  { label: "Spring", category: "framework", aliases: ["spring boot"] },
  { label: "Rails", category: "framework", aliases: ["ruby on rails"] },
  { label: "Next.js", category: "framework", aliases: ["nextjs"] },
  { label: "Selenium", category: "framework" },
  { label: "Playwright", category: "framework" },
  { label: "Cypress", category: "framework" },
  { label: "Appium", category: "framework" },
  { label: "pytest", category: "framework" },
  { label: "Jest", category: "framework" },
  { label: "Pandas", category: "framework" },
  { label: "NumPy", category: "framework" },
  { label: "PyTorch", category: "framework" },
  { label: "TensorFlow", category: "framework" },
  { label: "scikit-learn", category: "framework", aliases: ["sklearn"] },
  { label: "Transformers", category: "framework" },
  { label: "REST API", category: "framework", aliases: ["rest api", "rest apis", "restful api"] },
  { label: "GraphQL", category: "framework" },
  { label: "gRPC", category: "framework" },

  // Data and databases
  { label: "PostgreSQL", category: "data", aliases: ["postgres"] },
  { label: "MySQL", category: "data" },
  { label: "SQLite", category: "data" },
  { label: "MongoDB", category: "data" },
  { label: "Redis", category: "data" },
  { label: "Elasticsearch", category: "data" },
  { label: "Kafka", category: "data", aliases: ["apache kafka"] },
  { label: "RabbitMQ", category: "data" },
  { label: "Snowflake", category: "data" },
  { label: "BigQuery", category: "data" },
  { label: "dbt", category: "data" },
  { label: "Airflow", category: "data", aliases: ["apache airflow"] },
  { label: "Spark", category: "data", aliases: ["apache spark"] },
  { label: "ETL", category: "data", aliases: ["elt"] },
  { label: "data modelling", category: "data", aliases: ["data modeling"] },

  // Cloud and infrastructure
  { label: "AWS", category: "cloud", aliases: ["amazon web services"] },
  { label: "Azure", category: "cloud" },
  { label: "GCP", category: "cloud", aliases: ["google cloud"] },
  { label: "Docker", category: "cloud" },
  { label: "Kubernetes", category: "cloud", aliases: ["k8s"] },
  { label: "Terraform", category: "cloud" },
  { label: "Ansible", category: "cloud" },
  { label: "Linux", category: "cloud" },
  { label: "serverless", category: "cloud" },
  { label: "microservices", category: "cloud" },
  { label: "distributed systems", category: "cloud" },
  { label: "system design", category: "cloud" },

  // Tools and platforms
  { label: "Git", category: "tool" },
  { label: "GitHub Actions", category: "tool" },
  { label: "GitLab CI", category: "tool", aliases: ["gitlab"] },
  { label: "Jenkins", category: "tool" },
  { label: "CircleCI", category: "tool" },
  { label: "Jira", category: "tool" },
  { label: "Confluence", category: "tool" },
  { label: "Postman", category: "tool" },
  { label: "Figma", category: "tool" },
  { label: "Excel", category: "tool", risky: true },
  { label: "PowerPoint", category: "tool" },
  { label: "Tableau", category: "tool" },
  { label: "Power BI", category: "tool", aliases: ["powerbi"] },
  { label: "Looker", category: "tool" },

  // Practices and methods
  { label: "CI/CD", category: "practice", aliases: ["ci/cd", "ci cd", "continuous integration"] },
  { label: "test automation", category: "practice", aliases: ["automated testing"] },
  { label: "unit testing", category: "practice" },
  { label: "integration testing", category: "practice" },
  { label: "performance testing", category: "practice" },
  { label: "load testing", category: "practice" },
  { label: "regression testing", category: "practice", aliases: ["regression", "regression tests"] },
  { label: "manual testing", category: "practice" },
  { label: "test plans", category: "practice", aliases: ["test planning", "test cases"] },
  { label: "debugging", category: "practice" },
  { label: "code review", category: "practice", aliases: ["code reviews"] },
  { label: "monitoring", category: "practice" },
  { label: "observability", category: "practice" },
  { label: "Agile", category: "practice" },
  { label: "Scrum", category: "practice" },
  { label: "Kanban", category: "practice" },
  { label: "TDD", category: "practice", aliases: ["test driven development", "test-driven development"] },
  { label: "accessibility", category: "practice", aliases: ["a11y"] },
  { label: "security", category: "practice" },
  { label: "OAuth", category: "practice" },
  { label: "SAML", category: "practice" },
  { label: "machine learning", category: "practice", aliases: ["ml"] },
  { label: "data analysis", category: "practice", aliases: ["data analytics"] },
  { label: "incident response", category: "practice" },
  { label: "root cause analysis", category: "practice" },

  // Domain knowledge
  { label: "fintech", category: "domain" },
  { label: "payments", category: "domain" },
  { label: "healthcare", category: "domain" },
  { label: "e-commerce", category: "domain", aliases: ["ecommerce"] },
  { label: "SaaS", category: "domain" },
  { label: "logistics", category: "domain" },
  { label: "banking", category: "domain" },

  // Working with people
  { label: "stakeholder management", category: "soft", aliases: ["stakeholders"] },
  { label: "mentoring", category: "soft", aliases: ["mentorship"] },
  { label: "communication", category: "soft" },
  { label: "cross-functional collaboration", category: "soft", aliases: ["cross functional"] },
  { label: "documentation", category: "soft" },
  { label: "project management", category: "soft" },
  { label: "hiring", category: "soft" },

  // Certifications and education
  { label: "ISTQB", category: "credential" },
  { label: "AWS certification", category: "credential", aliases: ["aws certified"] },
  { label: "CKA", category: "credential" },
  { label: "PMP", category: "credential" },
  { label: "bachelor's degree", category: "credential", aliases: ["bachelor", "b.tech", "btech", "b.e."] },
  { label: "master's degree", category: "credential", aliases: ["master", "m.tech", "mtech"] },
  { label: "computer science degree", category: "credential", aliases: ["computer science"] },
];

export function normalize(text: string): string {
  let value = text.toLowerCase();
  for (const [phrase, alias] of ALIASES) value = value.split(phrase).join(alias);
  return value;
}

export function tokens(text: string): string[] {
  const found = normalize(text).match(TOKEN) ?? [];
  return found
    .map((t) => t.replace(/^[.-/]+|[.-/]+$/g, "").toLowerCase())
    .filter((t) => t.length > 1 && !STOP.has(t));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function skillPattern(skill: Skill): RegExp {
  const forms = [skill.label, ...(skill.aliases ?? [])].map(escapeRegExp);
  const body = forms.join("|");
  if (skill.risky) {
    // Ambiguous words ("Go", "Excel", "REST") only count in their real casing.
    const cased = [skill.label, ...(skill.aliases ?? [])]
      .filter((f) => /[A-Z]/.test(f))
      .map(escapeRegExp);
    if (!cased.length) return /$^/;
    return new RegExp(`(?<![A-Za-z0-9+#/])(?:${cased.join("|")})(?![A-Za-z0-9])`, "g");
  }
  return new RegExp(`(?<![a-z0-9+#/])(?:${body})s?(?![a-z0-9])`, "gi");
}

const COMPILED: { skill: Skill; pattern: RegExp }[] = SKILL_LEXICON.map((skill) => ({
  skill,
  pattern: skillPattern(skill),
}));

/** Canonical labels of every lexicon skill present in `text`. */
export function findSkills(text: string): string[] {
  const found: string[] = [];
  for (const { skill, pattern } of COMPILED) {
    pattern.lastIndex = 0;
    if (pattern.test(text)) found.push(skill.label);
  }
  // A label contained in a longer matched label ("React" in "React Native") is
  // still a real hit here: both are reported, longest first.
  return found.sort((a, b) => b.length - a.length || a.localeCompare(b));
}

export function skillCategory(label: string): SkillCategory | null {
  const hit = SKILL_LEXICON.find((s) => s.label === label);
  return hit ? hit.category : null;
}

export const STANDARD_SECTIONS: Record<string, string> = {
  summary: "summary",
  "professional summary": "summary",
  profile: "summary",
  objective: "summary",
  about: "summary",
  experience: "experience",
  "work experience": "experience",
  employment: "experience",
  "professional experience": "experience",
  "work history": "experience",
  education: "education",
  skills: "skills",
  "technical skills": "skills",
  "core skills": "skills",
  projects: "projects",
  "selected projects": "projects",
  certifications: "certifications",
  certificates: "certifications",
  awards: "awards",
  publications: "publications",
  languages: "languages",
};

export const EMAIL = /[\w.+-]+@[\w-]+\.[\w.]+/;
export const PHONE = /(?:\+?\d[\d ()-]{7,}\d)/;
