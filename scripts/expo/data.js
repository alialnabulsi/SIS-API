'use strict';

const periods = [
  ['fall', 2024, '2024-08-28', '2024-12-18', '2024-12-10'],
  ['spring', 2025, '2025-01-22', '2025-05-28', '2025-05-20'],
  ['fall', 2025, '2025-08-27', '2025-12-19', '2025-12-11'],
  ['spring', 2026, '2026-01-14', '2026-05-23', '2026-05-15'],
  ['fall', 2026, '2026-08-26', '2026-12-18', '2026-12-10'],
  ['spring', 2027, '2027-01-13', '2027-05-31', '2027-05-21'],
].map(([term, year, starts, ends, finals]) => ({ term, year, starts, ends, finals }));
const currentPeriod = 4;

const populations = [
  ['student', 'member', 'S', 150, 50],
  ['instructor', 'member', 'I', 5, 15],
  ['advisor', 'member', 'V', 3, 5],
  ['staff', 'member', 'T', 3, 5],
  ['academic_admin', 'admin', 'A', 3, 5],
  ['registrar_admin', 'admin', 'R', 3, 5],
  ['system_admin', 'admin', 'Y', 3, 5],
];

const firstNames = [
  'Nour', 'Karim', 'Layla', 'Rami', 'Yara', 'Nadine', 'Omar', 'Maya',
  'Hadi', 'Salma', 'Tarek', 'Lina', 'Mariam', 'Samir', 'Rita', 'Jad',
  'Zeina', 'Fadi', 'Reem', 'Elias', 'Dalia', 'Sami', 'Farah', 'Rana',
  'Ghina', 'Tala', 'Youssef', 'Mira', 'Ralph', 'Aline', 'Jana', 'Michel',
];
const lastNames = [
  'Khoury', 'Haddad', 'Nassar', 'Mansour', 'Saliba', 'Karam', 'Saad', 'Daher',
  'Jaber', 'Hanna', 'Aoun', 'Issa', 'Khalil', 'Maalouf', 'Farhat', 'Sayegh',
];

function identities() {
  let position = 0;
  return populations.flatMap(([role, category, prefix, trial, background]) =>
    Array.from({ length: trial + background }, (_, index) => {
      const number = String(index + 1).padStart(3, '0');
      const sisId = 'EXPO' + prefix + number;
      const group = Math.floor(position / firstNames.length);
      const firstName = firstNames[position % firstNames.length];
      const lastName = lastNames[(group + position * 7) % lastNames.length];
      position += 1;
      return {
        seedId: 'balamandian-expo-v1/' + role + '/' + number,
        sisId,
        firstName,
        lastName,
        email: sisId.toLowerCase() + '@expo.example.invalid',
        roles: [role],
        classification: index < trial ? 'trial' : 'background',
        publicReservationEligible: role === 'student' && index < trial,
        operatorOnly: category === 'admin',
      };
    })
  );
}

// Published course identifiers and a representative subset of each curriculum.
// Each item is [code, title, credits, prerequisites, corequisite].
const computing = [
  [
    ['CSIS 200', 'Introduction to Computers & Programming', 3, [], 'CSIS 285'],
    ['CSIS 285', 'Basic Programming Lab', 1, [], 'CSIS 200'],
    ['CSIS 222', 'Networking Principles and Design', 1],
    ['MATH 201', 'Mathematics for Computation', 4],
  ],
  [
    ['CSIS 215', 'Object Oriented Programming', 3, ['CSIS 200'], 'CSIS 286'],
    ['CSIS 286', 'Object Oriented Programming Lab', 1, [], 'CSIS 215'],
    ['CSIS 270', 'Databases', 3, ['CSIS 200']],
    ['CSIS 221', 'Operating Systems', 3, ['CSIS 200']],
  ],
  [
    ['CSIS 216', 'Data Structures', 3, ['CSIS 215'], 'CSIS 287'],
    ['CSIS 287', 'Data Structures Lab', 1, [], 'CSIS 216'],
    ['MATH 246', 'Probability', 3],
    ['CSIS 228', 'Web Programming', 3, ['CSIS 215', 'CSIS 222', 'CSIS 270']],
    ['CSIS 235', 'Mobile Computing', 3, ['CSIS 215', 'CSIS 222', 'CSIS 270']],
  ],
  [
    ['CSIS 284', 'Software Analysis and Design', 3, ['CSIS 228', 'CSIS 235']],
    ['CSIS 223', 'Network Configuration and Programming', 3, ['CSIS 215', 'CSIS 222']],
    ['MATH 241', 'Statistics I', 3, ['MATH 246']],
  ],
  [
    ['CSIS 260', 'Introduction to Artificial Intelligence', 3, ['CSIS 216']],
    ['CSIS 277', 'Information Systems Management', 3, ['CSIS 284']],
    ['CSIS 279', 'Advances in Computer Science', 3, ['CSIS 228', 'CSIS 235']],
  ],
  [
    ['CSIS 217', 'Advanced Data Structures', 3, ['CSIS 216']],
    ['CSIS 250', 'Computer Graphics', 3, ['CSIS 216']],
    ['CSIS 290', 'Senior Project', 3, ['CSIS 279', 'CSIS 284']],
  ],
];

const mathematics = [
  [
    ['MATH 200', 'Calculus I', 3],
    ['MATH 211', 'Linear Algebra I', 3],
    ['MATH 220', 'History of Mathematics', 3],
  ],
  [
    ['MATH 202', 'Calculus II', 3, ['MATH 200']],
    ['MATH 212', 'Linear Algebra II', 3, ['MATH 211']],
    ['MATH 246', 'Probability', 3],
  ],
  [
    ['MATH 205', 'Real Analysis', 3, ['MATH 202']],
    ['MATH 241', 'Statistics I', 3, ['MATH 246']],
    ['MATH 270', 'Differential Equations', 3, ['MATH 200']],
  ],
  [
    ['MATH 206', 'General Topology', 3, ['MATH 205']],
    ['MATH 221', 'Number Theory', 3, ['MATH 211']],
    ['MATH 208', 'Complex Analysis', 3, ['MATH 205']],
  ],
  [
    ['MATH 210', 'Abstract Algebra', 3, ['MATH 200']],
    ['MATH 243', 'Statistics II', 3, ['MATH 241']],
    ['MATH 261', 'Operations Research', 3],
  ],
  [
    ['MATH 244', 'Categorical Data Analysis', 3],
    ['MATH 245', 'Stochastic Processes', 3],
    ['MATH 264', 'Game Theory & Decision Analysis', 3, ['MATH 261']],
  ],
];

const business = [
  [
    ['ACCT 210', 'Financial Accounting I', 3],
    ['ECON 201', 'Survey of Economics', 3],
    ['MGMT 220', 'Principles of Management', 3],
  ],
  [
    ['ACFI 211', 'Financial Accounting II', 3, ['ACCT 210']],
    ['MRKT 220', 'Principles of Marketing', 3],
    ['MGMT 230', 'Organizational Behavior', 3, ['MGMT 220']],
  ],
  [
    ['ACCT 230', 'Intermediate Financial Accounting', 3, ['ACFI 211']],
    ['MRKT 230', 'Consumer Behavior', 3, ['MRKT 220']],
    ['MGMT 240', 'Human Resources Management', 3, ['MGMT 220']],
  ],
  [
    ['ACCT 231', 'Advanced Financial Accounting', 3, ['ACCT 230']],
    ['MRKT 235', 'Services Marketing Excellence', 3, ['MRKT 220']],
    ['MGMT 250', 'Organization Development and Change', 3, ['MGMT 220']],
  ],
  [
    ['ACCT 242', 'Fraud Examination', 3, ['ACFI 211']],
    ['MRKT 245', 'IMC, Advertising & Promotion', 3, ['MRKT 220']],
    ['MGMT 255', 'Innovation and Entrepreneurship', 3, ['MGMT 220']],
  ],
  [
    ['ACCT 260', 'Auditing', 3, ['ACCT 230']],
    ['MRKT 240', 'Marketing Research and Analytics', 3, ['MRKT 220']],
    ['MGMT 295', 'Essentials of Project Management', 3, ['MGMT 220']],
  ],
];

const programs = [
  { key: 'CS', levels: computing },
  { key: 'MATH', levels: mathematics },
  { key: 'BUS', levels: business },
];
const tracks = [
  { program: 'CS', campus: 'KOURA', key: 'CS' },
  { program: 'MATH', campus: 'KOURA', key: 'MA' },
  { program: 'BUS', campus: 'KOURA', key: 'BK' },
  { program: 'BUS', campus: 'SEG', key: 'BS' },
];

module.exports = { currentPeriod, identities, periods, populations, programs, tracks };
