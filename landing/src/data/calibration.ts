// Generated from data/threshold-calibration-2026-09-22T21-39-24-803Z.json (threshold calibration run, nomic task prefixes on). Do not edit by hand.
export type CalKind = 'answerable' | 'unrelated' | 'nearMiss';
export const calibrationMeta = {"file": "threshold-calibration-2026-09-22T21-39-24-803Z.json", "date": "2026-09-22", "answerable": 113, "unrelated": 20, "nearMiss": 58, "nearMissPastGate": 26, "maxUnrelated": 0.567, "minAnswerable": 0.64, "threshold": 0.63} as const;
export const calibrationBins = [{"from": 0.4, "answerable": 0, "unrelated": 1, "nearMiss": 0}, {"from": 0.42, "answerable": 0, "unrelated": 0, "nearMiss": 0}, {"from": 0.44, "answerable": 0, "unrelated": 1, "nearMiss": 0}, {"from": 0.46, "answerable": 0, "unrelated": 3, "nearMiss": 0}, {"from": 0.48, "answerable": 0, "unrelated": 2, "nearMiss": 0}, {"from": 0.5, "answerable": 0, "unrelated": 3, "nearMiss": 2}, {"from": 0.52, "answerable": 0, "unrelated": 4, "nearMiss": 2}, {"from": 0.54, "answerable": 0, "unrelated": 4, "nearMiss": 3}, {"from": 0.56, "answerable": 0, "unrelated": 2, "nearMiss": 10}, {"from": 0.58, "answerable": 0, "unrelated": 0, "nearMiss": 2}, {"from": 0.6, "answerable": 0, "unrelated": 0, "nearMiss": 10}, {"from": 0.62, "answerable": 1, "unrelated": 0, "nearMiss": 5}, {"from": 0.64, "answerable": 1, "unrelated": 0, "nearMiss": 2}, {"from": 0.66, "answerable": 4, "unrelated": 0, "nearMiss": 11}, {"from": 0.68, "answerable": 3, "unrelated": 0, "nearMiss": 5}, {"from": 0.7, "answerable": 10, "unrelated": 0, "nearMiss": 3}, {"from": 0.72, "answerable": 12, "unrelated": 0, "nearMiss": 3}, {"from": 0.74, "answerable": 14, "unrelated": 0, "nearMiss": 0}, {"from": 0.76, "answerable": 7, "unrelated": 0, "nearMiss": 0}, {"from": 0.78, "answerable": 13, "unrelated": 0, "nearMiss": 0}, {"from": 0.8, "answerable": 13, "unrelated": 0, "nearMiss": 0}, {"from": 0.82, "answerable": 18, "unrelated": 0, "nearMiss": 0}, {"from": 0.84, "answerable": 9, "unrelated": 0, "nearMiss": 0}, {"from": 0.86, "answerable": 5, "unrelated": 0, "nearMiss": 0}, {"from": 0.88, "answerable": 2, "unrelated": 0, "nearMiss": 0}, {"from": 0.9, "answerable": 1, "unrelated": 0, "nearMiss": 0}];
export const calibrationQuestions: { q: string; score: number; kind: CalKind }[] = [
{
"q": "How many vacation days do I get per year?",
"score": 0.822,
"kind": "answerable"
},
{
"q": "What is the accrual rate after five years of service?",
"score": 0.715,
"kind": "answerable"
},
{
"q": "Do I need manager approval to work remotely?",
"score": 0.716,
"kind": "answerable"
},
{
"q": "What are the core hours for remote employees?",
"score": 0.855,
"kind": "answerable"
},
{
"q": "How much of the health insurance premium does the employer pay?",
"score": 0.811,
"kind": "answerable"
},
{
"q": "When does health coverage begin?",
"score": 0.754,
"kind": "answerable"
},
{
"q": "How long do I have to wait before joining the 401(k)?",
"score": 0.798,
"kind": "answerable"
},
{
"q": "What is the company match on retirement contributions?",
"score": 0.687,
"kind": "answerable"
},
{
"q": "How long is paid parental leave?",
"score": 0.856,
"kind": "answerable"
},
{
"q": "Where is the corporate headquarters located?",
"score": 0.676,
"kind": "answerable"
},
{
"q": "What are the business hours of the headquarters?",
"score": 0.836,
"kind": "answerable"
},
{
"q": "How long does expense reimbursement take to process?",
"score": 0.73,
"kind": "answerable"
},
{
"q": "What class of flight is required for short trips under four hours?",
"score": 0.753,
"kind": "answerable"
},
{
"q": "What is the annual training budget for employees?",
"score": 0.839,
"kind": "answerable"
},
{
"q": "Do unused training funds roll over to the next year?",
"score": 0.664,
"kind": "answerable"
},
{
"q": "How often are engineering workstations refreshed?",
"score": 0.836,
"kind": "answerable"
},
{
"q": "How much notice is required for a non-cause termination?",
"score": 0.824,
"kind": "answerable"
},
{
"q": "When are final paychecks issued after termination?",
"score": 0.783,
"kind": "answerable"
},
{
"q": "How often are performance reviews conducted?",
"score": 0.823,
"kind": "answerable"
},
{
"q": "What needs to happen with a lost building badge?",
"score": 0.812,
"kind": "answerable"
},
{
"q": "How much annual time off do employees earn before reaching five years on the job?",
"score": 0.776,
"kind": "answerable"
},
{
"q": "What financial cushion does the firm provide each year for staff to pursue courses or conferences?",
"score": 0.64,
"kind": "answerable"
},
{
"q": "If my role ends without any wrongdoing on my part, how much advance warning am I owed?",
"score": 0.662,
"kind": "answerable"
},
{
"q": "How soon after my start date can my medical benefits kick in?",
"score": 0.685,
"kind": "answerable"
},
{
"q": "What portion of my insurance costs does the company cover for people I add to my plan, like a spouse?",
"score": 0.745,
"kind": "answerable"
},
{
"q": "How quickly must I let security know if I can't find my access card?",
"score": 0.741,
"kind": "answerable"
},
{
"q": "How long after wrapping up my job here will I receive my last paycheck?",
"score": 0.721,
"kind": "answerable"
},
{
"q": "Roughly how frequently does engineering get new computers?",
"score": 0.783,
"kind": "answerable"
},
{
"q": "What does the 80% employer premium cover?",
"score": 0.736,
"kind": "answerable"
},
{
"q": "Explain the 2000 dollars training budget.",
"score": 0.785,
"kind": "answerable"
},
{
"q": "What happens after 90 days of employment for retirement?",
"score": 0.753,
"kind": "answerable"
},
{
"q": "Tell me about the 12 weeks of paid parental leave.",
"score": 0.817,
"kind": "answerable"
},
{
"q": "What is the four hour rule for lost badges?",
"score": 0.757,
"kind": "answerable"
},
{
"q": "What is required for flights under four hours?",
"score": 0.736,
"kind": "answerable"
},
{
"q": "What is the twice annually review schedule?",
"score": 0.714,
"kind": "answerable"
},
{
"q": "remote approval days",
"score": 0.702,
"kind": "answerable"
},
{
"q": "badge lost policy",
"score": 0.72,
"kind": "answerable"
},
{
"q": "sick leave carryover",
"score": 0.718,
"kind": "answerable"
},
{
"q": "flight economy four hours",
"score": 0.681,
"kind": "answerable"
},
{
"q": "satellite office hours",
"score": 0.856,
"kind": "answerable"
},
{
"q": "promotion calibration committee",
"score": 0.787,
"kind": "answerable"
},
{
"q": "workstation refresh cycle",
"score": 0.713,
"kind": "answerable"
},
{
"q": "How much PTO do I accrue annually?",
"score": 0.752,
"kind": "answerable"
},
{
"q": "How many WFH days are allowed weekly?",
"score": 0.738,
"kind": "answerable"
},
{
"q": "What are the HQ's opening hours?",
"score": 0.739,
"kind": "answerable"
},
{
"q": "Is there a stipend for prof dev?",
"score": 0.716,
"kind": "answerable"
},
{
"q": "What's the intl remote work limit?",
"score": 0.772,
"kind": "answerable"
},
{
"q": "How much does the co match for HSA contributions?",
"score": 0.722,
"kind": "answerable"
},
{
"q": "How many days per week can I work remotely under the standard policy?",
"score": 0.814,
"kind": "answerable"
},
{
"q": "How long can I work remotely while temporarily relocated to another country?",
"score": 0.891,
"kind": "answerable"
},
{
"q": "How many vacation days do new employees accrue before their fifth work anniversary?",
"score": 0.822,
"kind": "answerable"
},
{
"q": "How many paid sick days do employees get each year?",
"score": 0.825,
"kind": "answerable"
},
{
"q": "What percentage of base salary does the company match toward my 401(k)?",
"score": 0.754,
"kind": "answerable"
},
{
"q": "What percentage does the company contribute annually to my HSA?",
"score": 0.791,
"kind": "answerable"
},
{
"q": "How often are standard performance reviews held during the year?",
"score": 0.809,
"kind": "answerable"
},
{
"q": "How often does the promotion calibration committee meet?",
"score": 0.836,
"kind": "answerable"
},
{
"q": "What time does the Austin headquarters open in the morning?",
"score": 0.851,
"kind": "answerable"
},
{
"q": "What time does the Denver satellite office open?",
"score": 0.885,
"kind": "answerable"
},
{
"q": "How many paid vacation days do I get in my first five years of service?",
"score": 0.813,
"kind": "answerable"
},
{
"q": "Who handles violations of the professional behavior code?",
"score": 0.757,
"kind": "answerable"
},
{
"q": "How often are workstations refreshed for engineering staff?",
"score": 0.847,
"kind": "answerable"
},
{
"q": "What is the maximum consecutive weeks I can work remotely while temporarily outside my home country?",
"score": 0.847,
"kind": "answerable"
},
{
"q": "What is the timeframe for reporting incidents of harassment?",
"score": 0.76,
"kind": "answerable"
},
{
"q": "Who reviews applications for open positions within the company?",
"score": 0.761,
"kind": "answerable"
},
{
"q": "What is the minimum annual income required to be considered an independent contractor?",
"score": 0.845,
"kind": "answerable"
},
{
"q": "Who needs to approve changes to the master branch?",
"score": 0.712,
"kind": "answerable"
},
{
"q": "What documentation is required for all architecture decisions?",
"score": 0.83,
"kind": "answerable"
},
{
"q": "What is the minimum encryption method used to store secrets in Vault?",
"score": 0.794,
"kind": "answerable"
},
{
"q": "What is the maximum file size for storing personal files on approved cloud storage services?",
"score": 0.821,
"kind": "answerable"
},
{
"q": "What are data classification levels labeled with?",
"score": 0.831,
"kind": "answerable"
},
{
"q": "How often do we need to update our company-owned devices?",
"score": 0.829,
"kind": "answerable"
},
{
"q": "What is the time frame for reviewing and acknowledging the company's Acceptable Use Policy?",
"score": 0.83,
"kind": "answerable"
},
{
"q": "What is the minimum retention period for offsite backups of critical data?",
"score": 0.847,
"kind": "answerable"
},
{
"q": "How long does it take for the vulnerability disclosure team to confirm a reported security issue?",
"score": 0.908,
"kind": "answerable"
},
{
"q": "What happens to an employee who violates the insider trading policy?",
"score": 0.793,
"kind": "answerable"
},
{
"q": "What is the minimum length of time Company X retains records?",
"score": 0.864,
"kind": "answerable"
},
{
"q": "What is the minimum value of a proposed transaction that requires review by the Antitrust Compliance Officer?",
"score": 0.817,
"kind": "answerable"
},
{
"q": "How quickly must a suspicious phishing email be reported to the security team?",
"score": 0.867,
"kind": "answerable"
},
{
"q": "How quickly must a suspected FCPA or bribery violation be reported to the Compliance Officer?",
"score": 0.862,
"kind": "answerable"
},
{
"q": "How quickly must a harassment or discrimination incident be reported for investigation?",
"score": 0.788,
"kind": "answerable"
},
{
"q": "How quickly must a data breach or compromised account be reported to Information Security?",
"score": 0.868,
"kind": "answerable"
},
{
"q": "What is the minimum retention period for general company data under IT policy?",
"score": 0.765,
"kind": "answerable"
},
{
"q": "What is the minimum retention period for company records under the compliance policy?",
"score": 0.741,
"kind": "answerable"
},
{
"q": "What is the minimum retention period for offsite data backups?",
"score": 0.827,
"kind": "answerable"
},
{
"q": "How many code reviewers are required to approve a change to the master branch, and how many must be senior?",
"score": 0.807,
"kind": "answerable"
},
{
"q": "How many senior developers must approve a proposed database schema migration?",
"score": 0.769,
"kind": "answerable"
},
{
"q": "What percentage of base salary does the company contribute to an HSA account?",
"score": 0.82,
"kind": "answerable"
},
{
"q": "What is the overtime pay rate for non-exempt employees?",
"score": 0.806,
"kind": "answerable"
},
{
"q": "At what contract value does the CEO have to sign off personally?",
"score": 0.806,
"kind": "answerable"
},
{
"q": "How much PTO do I accrue during my first five years?",
"score": 0.753,
"kind": "answerable"
},
{
"q": "How many WFH days are allowed per week under the standard policy?",
"score": 0.756,
"kind": "answerable"
},
{
"q": "What kind of support does the EAP offer to employees?",
"score": 0.804,
"kind": "answerable"
},
{
"q": "What's the intl remote work limit under company policy?",
"score": 0.798,
"kind": "answerable"
},
{
"q": "How much does the co match for HSA contributions?",
"score": 0.722,
"kind": "answerable"
},
{
"q": "How long after being hired can I start contributing to a health savings account?",
"score": 0.821,
"kind": "answerable"
},
{
"q": "If a close relative passes away, how much paid time off can I take?",
"score": 0.749,
"kind": "answerable"
},
{
"q": "How soon do new employees need to finish their required cybersecurity training?",
"score": 0.869,
"kind": "answerable"
},
{
"q": "How long do I have to sign over my inventions and ideas to the company after I'm hired?",
"score": 0.785,
"kind": "answerable"
},
{
"q": "What's the largest deal size a Vice President can approve without going higher up?",
"score": 0.641,
"kind": "answerable"
},
{
"q": "How fast does the on-call engineer get paged when something goes seriously wrong in production?",
"score": 0.813,
"kind": "answerable"
},
{
"q": "How many people need to sign off before a new open-source library gets added to our codebase?",
"score": 0.72,
"kind": "answerable"
},
{
"q": "How much runway does a departing employee's manager give before final access is cut off?",
"score": 0.662,
"kind": "answerable"
},
{
"q": "What is the maximum feature branch lifetime?",
"score": 0.782,
"kind": "answerable"
},
{
"q": "What is the test coverage requirement for bug fixes?",
"score": 0.818,
"kind": "answerable"
},
{
"q": "What encryption standard is required for company devices?",
"score": 0.852,
"kind": "answerable"
},
{
"q": "What is the maximum BYOD expense allowance per year?",
"score": 0.729,
"kind": "answerable"
},
{
"q": "What is the antitrust review threshold for a proposed transaction?",
"score": 0.735,
"kind": "answerable"
},
{
"q": "What is the minimum NDA validity period?",
"score": 0.769,
"kind": "answerable"
},
{
"q": "feature branch lifetime limit",
"score": 0.781,
"kind": "answerable"
},
{
"q": "backup retention days",
"score": 0.761,
"kind": "answerable"
},
{
"q": "antitrust transaction threshold",
"score": 0.721,
"kind": "answerable"
},
{
"q": "BYOD expense allowance",
"score": 0.712,
"kind": "answerable"
},
{
"q": "offboarding access revocation timeframe",
"score": 0.836,
"kind": "answerable"
},
{
"q": "Who is the current CEO of the company?",
"score": 0.564,
"kind": "nearMiss"
},
{
"q": "What is the company's stock ticker symbol?",
"score": 0.543,
"kind": "nearMiss"
},
{
"q": "What was the company's annual revenue last year?",
"score": 0.575,
"kind": "nearMiss"
},
{
"q": "Who are the company's top three customers?",
"score": 0.514,
"kind": "nearMiss"
},
{
"q": "What is the dress code in the office?",
"score": 0.653,
"kind": "nearMiss"
},
{
"q": "What are the salary bands for the Senior Engineer role?",
"score": 0.564,
"kind": "nearMiss"
},
{
"q": "Is there parking reimbursement for employees?",
"score": 0.669,
"kind": "nearMiss"
},
{
"q": "Does the company offer a gym membership subsidy?",
"score": 0.574,
"kind": "nearMiss"
},
{
"q": "Can I bring my dog to the office?",
"score": 0.586,
"kind": "nearMiss"
},
{
"q": "How many free lunches are provided each week?",
"score": 0.602,
"kind": "nearMiss"
},
{
"q": "How many stock options do new hires receive?",
"score": 0.601,
"kind": "nearMiss"
},
{
"q": "How many paid public holidays does the company observe each year?",
"score": 0.703,
"kind": "nearMiss"
},
{
"q": "What is the maximum nightly hotel rate allowed on business trips?",
"score": 0.685,
"kind": "nearMiss"
},
{
"q": "What laptop brand do engineers get?",
"score": 0.671,
"kind": "nearMiss"
},
{
"q": "How much is the monthly internet stipend for remote employees?",
"score": 0.689,
"kind": "nearMiss"
},
{
"q": "Am I allowed to have a second job outside the company?",
"score": 0.64,
"kind": "nearMiss"
},
{
"q": "Who is the head of the HR department?",
"score": 0.538,
"kind": "nearMiss"
},
{
"q": "What is the company's mission statement?",
"score": 0.617,
"kind": "nearMiss"
},
{
"q": "How many employees does the company have?",
"score": 0.625,
"kind": "nearMiss"
},
{
"q": "What is the phone number for the IT help desk?",
"score": 0.549,
"kind": "nearMiss"
},
{
"q": "Which AWS region hosts our production environment?",
"score": 0.537,
"kind": "nearMiss"
},
{
"q": "What is the guest Wi-Fi password?",
"score": 0.514,
"kind": "nearMiss"
},
{
"q": "How long is the probation period for new hires?",
"score": 0.666,
"kind": "nearMiss"
},
{
"q": "How much severance pay do laid-off employees receive?",
"score": 0.664,
"kind": "nearMiss"
},
{
"q": "Does the company sponsor work visas for new hires?",
"score": 0.626,
"kind": "nearMiss"
},
{
"q": "What is the daily meal per diem while traveling?",
"score": 0.611,
"kind": "nearMiss"
},
{
"q": "Can unused sick days be cashed out at the end of the year?",
"score": 0.728,
"kind": "nearMiss"
},
{
"q": "What is the company's carbon reduction target?",
"score": 0.541,
"kind": "nearMiss"
},
{
"q": "Who approves marketing press releases before publication?",
"score": 0.699,
"kind": "nearMiss"
},
{
"q": "What is the capital of France?",
"score": 0.479,
"kind": "unrelated"
},
{
"q": "What is the distance from Earth to the Moon?",
"score": 0.553,
"kind": "unrelated"
},
{
"q": "How do I bake a chocolate cake?",
"score": 0.466,
"kind": "unrelated"
},
{
"q": "Who wrote Romeo and Juliet?",
"score": 0.419,
"kind": "unrelated"
},
{
"q": "What is the boiling point of water in Fahrenheit?",
"score": 0.516,
"kind": "unrelated"
},
{
"q": "How do I change a flat tire?",
"score": 0.508,
"kind": "unrelated"
},
{
"q": "What is the tallest mountain in the world?",
"score": 0.519,
"kind": "unrelated"
},
{
"q": "Explain how photosynthesis works.",
"score": 0.529,
"kind": "unrelated"
},
{
"q": "Who won the 2018 FIFA World Cup?",
"score": 0.475,
"kind": "unrelated"
},
{
"q": "Recommend a good science fiction novel.",
"score": 0.557,
"kind": "unrelated"
},
{
"q": "Who is the current CEO of the company?",
"score": 0.564,
"kind": "nearMiss"
},
{
"q": "What is the company's stock ticker symbol?",
"score": 0.613,
"kind": "nearMiss"
},
{
"q": "What was the company's annual revenue last year?",
"score": 0.575,
"kind": "nearMiss"
},
{
"q": "Who are the company's top three customers?",
"score": 0.566,
"kind": "nearMiss"
},
{
"q": "What is the dress code in the office?",
"score": 0.653,
"kind": "nearMiss"
},
{
"q": "What are the salary bands for the Senior Engineer role?",
"score": 0.564,
"kind": "nearMiss"
},
{
"q": "Is there parking reimbursement for employees?",
"score": 0.669,
"kind": "nearMiss"
},
{
"q": "Does the company offer a gym membership subsidy?",
"score": 0.587,
"kind": "nearMiss"
},
{
"q": "Can I bring my dog to the office?",
"score": 0.63,
"kind": "nearMiss"
},
{
"q": "How many free lunches are provided each week?",
"score": 0.602,
"kind": "nearMiss"
},
{
"q": "How many stock options do new hires receive?",
"score": 0.663,
"kind": "nearMiss"
},
{
"q": "How many paid public holidays does the company observe each year?",
"score": 0.703,
"kind": "nearMiss"
},
{
"q": "What is the maximum nightly hotel rate allowed on business trips?",
"score": 0.685,
"kind": "nearMiss"
},
{
"q": "What laptop brand do engineers get?",
"score": 0.671,
"kind": "nearMiss"
},
{
"q": "How much is the monthly internet stipend for remote employees?",
"score": 0.689,
"kind": "nearMiss"
},
{
"q": "Am I allowed to have a second job outside the company?",
"score": 0.64,
"kind": "nearMiss"
},
{
"q": "Who is the head of the HR department?",
"score": 0.61,
"kind": "nearMiss"
},
{
"q": "What is the company's mission statement?",
"score": 0.664,
"kind": "nearMiss"
},
{
"q": "How many employees does the company have?",
"score": 0.664,
"kind": "nearMiss"
},
{
"q": "What is the phone number for the IT help desk?",
"score": 0.565,
"kind": "nearMiss"
},
{
"q": "Which AWS region hosts our production environment?",
"score": 0.58,
"kind": "nearMiss"
},
{
"q": "What is the guest Wi-Fi password?",
"score": 0.61,
"kind": "nearMiss"
},
{
"q": "How long is the probation period for new hires?",
"score": 0.739,
"kind": "nearMiss"
},
{
"q": "How much severance pay do laid-off employees receive?",
"score": 0.672,
"kind": "nearMiss"
},
{
"q": "Does the company sponsor work visas for new hires?",
"score": 0.669,
"kind": "nearMiss"
},
{
"q": "What is the daily meal per diem while traveling?",
"score": 0.611,
"kind": "nearMiss"
},
{
"q": "Can unused sick days be cashed out at the end of the year?",
"score": 0.728,
"kind": "nearMiss"
},
{
"q": "What is the company's carbon reduction target?",
"score": 0.616,
"kind": "nearMiss"
},
{
"q": "Who approves marketing press releases before publication?",
"score": 0.705,
"kind": "nearMiss"
},
{
"q": "What is the capital of France?",
"score": 0.481,
"kind": "unrelated"
},
{
"q": "What is the distance from Earth to the Moon?",
"score": 0.553,
"kind": "unrelated"
},
{
"q": "How do I bake a chocolate cake?",
"score": 0.551,
"kind": "unrelated"
},
{
"q": "Who wrote Romeo and Juliet?",
"score": 0.445,
"kind": "unrelated"
},
{
"q": "What is the boiling point of water in Fahrenheit?",
"score": 0.537,
"kind": "unrelated"
},
{
"q": "How do I change a flat tire?",
"score": 0.53,
"kind": "unrelated"
},
{
"q": "What is the tallest mountain in the world?",
"score": 0.524,
"kind": "unrelated"
},
{
"q": "Explain how photosynthesis works.",
"score": 0.56,
"kind": "unrelated"
},
{
"q": "Who won the 2018 FIFA World Cup?",
"score": 0.498,
"kind": "unrelated"
},
{
"q": "Recommend a good science fiction novel.",
"score": 0.567,
"kind": "unrelated"
}
];
