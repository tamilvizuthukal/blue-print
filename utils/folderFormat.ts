import { Blueprint, QuestionPaperType, User } from '../types';
import { getCurrentAcademicYear } from '../services/db';

/**
 * Sanitizes a single path segment for safe filesystem / ZIP folder creation.
 */
export const sanitizeFolderSegment = (value: unknown): string =>
    String(value ?? '')
        .trim()
        .replace(/[\\/:*?"<>|]+/g, '-')
        .replace(/\s+/g, ' ')
        .trim();

/**
 * Resolves the canonical set letter ('A' | 'B' | 'C' | ...) from a blueprint.
 */
export const resolveSetLetter = (bp: Pick<Blueprint, 'questionPaperTypeName' | 'setId'>): string => {
    const rawSet = String(bp.setId || '').replace(/^set\s*[-_ ]*/i, '').trim().toUpperCase();
    if (/^[A-Z0-9]+$/.test(rawSet)) return rawSet;
    const typeName = String(bp.questionPaperTypeName || '').trim();
    if (/type\s*1\b/i.test(typeName)) return 'A';
    if (/type\s*2\b/i.test(typeName)) return 'B';
    if (/type\s*3\b/i.test(typeName)) return 'C';
    return 'A';
};

/**
 * Formats Set folder name: "Set A", "Set B", "Set C".
 */
export const formatStandardSetFolder = (bpOrSet: Pick<Blueprint, 'questionPaperTypeName' | 'setId'> | string): string => {
    const letter = typeof bpOrSet === 'string'
        ? (bpOrSet.replace(/^set\s*[-_ ]*/i, '').trim().toUpperCase() || 'A')
        : resolveSetLetter(bpOrSet);
    return `Set ${letter}`;
};

/**
 * Formats Class folder name: "Class 8", "Class 9", "Class 10".
 */
export const formatStandardClassFolder = (classLevel: unknown): string => {
    const raw = String(classLevel ?? '').trim();
    const match = raw.match(/(\d{1,2})/);
    if (match) {
        return `Class ${Number(match[1])}`;
    }
    return sanitizeFolderSegment(raw) || 'Class 9';
};

/**
 * Formats Subject folder name: "<ClassNum> Tamil AT", "<ClassNum> Tamil BT", e.g., "8 Tamil AT".
 */
export const formatStandardSubjectFolder = (subject: unknown, classLevel?: unknown): string => {
    const subStr = String(subject ?? '').trim();
    const classMatch = String(classLevel ?? '').match(/(\d{1,2})/);
    const classNum = classMatch ? String(Number(classMatch[1])) : '';

    let baseSubject = sanitizeFolderSegment(subStr);
    if (/\bAT\b/i.test(subStr) || /tamil[-_ ]*at/i.test(subStr) || subStr.includes('முதல்')) {
        baseSubject = 'Tamil AT';
    } else if (/\bBT\b/i.test(subStr) || /tamil[-_ ]*bt/i.test(subStr) || subStr.includes('இரண்டாம்')) {
        baseSubject = 'Tamil BT';
    }

    if (classNum && baseSubject) {
        const startsWithClass = new RegExp(`^${classNum}\\b`).test(baseSubject);
        return startsWithClass ? baseSubject : `${classNum} ${baseSubject}`;
    }
    return baseSubject || 'General';
};

export interface StandardExamFolderParts {
    examFolder: string;
    setFolder: string;
    classFolder: string;
    subjectFolder: string;
    relativePath: string;
}

/**
 * Builds the standardized folder hierarchy:
 * <Exam Name> / Set A / Class 8 / 8 Tamil AT
 */
export const formatStandardExamPaths = (
    bp: Pick<Blueprint, 'examTerm' | 'academicYear' | 'questionPaperTypeName' | 'setId' | 'classLevel' | 'subject'>,
    examNameOverride?: string
): StandardExamFolderParts => {
    const term = bp.examTerm;
    const year = bp.academicYear || getCurrentAcademicYear();
    const examFolder = sanitizeFolderSegment(examNameOverride || `${term} (${year})`);
    const setFolder = formatStandardSetFolder(bp);
    const classFolder = formatStandardClassFolder(bp.classLevel);
    const subjectFolder = formatStandardSubjectFolder(bp.subject, bp.classLevel);
    return {
        examFolder,
        setFolder,
        classFolder,
        subjectFolder,
        relativePath: `${setFolder}/${classFolder}/${subjectFolder}`,
    };
};

/**
 * Builds the canonical base filename (without extension) for a blueprint's .txt / .designcraft / .pdf.
 */
export const buildStandardPaperBaseName = (
    bp: Blueprint,
    _teacher?: User,
    paperType?: QuestionPaperType
): string => {
    const clean = (value: unknown) =>
        String(value ?? '').trim().replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ');

    const classLabel = formatStandardClassFolder(bp.classLevel);
    const subjectLabel = clean(bp.subject);
    const typeLabel = clean(bp.questionPaperTypeName || paperType?.name || 'Type');
    const rawSet = clean(bp.setId || 'A');
    const setLabel = /^set\b/i.test(rawSet) ? rawSet : `SET ${rawSet}`;
    return [classLabel, subjectLabel, typeLabel, setLabel]
        .filter(Boolean)
        .join('_');
};

/**
 * Builds the Teacher Details text content to save inside each Set/Class/Subject folder.
 */
export const buildTeacherDetailsText = (
    bp: Pick<Blueprint, 'ownerName' | 'classLevel' | 'subject' | 'questionPaperTypeName' | 'setId' | 'examTerm' | 'academicYear'>,
    teacher?: User
): string => {
    const name = teacher?.fullName || teacher?.name || bp.ownerName || 'N/A';
    const pen = teacher?.pen || 'N/A';
    const school = teacher?.schoolName || 'N/A';
    const mobile = teacher?.mobile || teacher?.phoneNumber || 'N/A';
    const email = teacher?.email || teacher?.emailPersonal || teacher?.emailSchool || 'N/A';
    const designation = teacher?.designation || 'N/A';
    const district = teacher?.district || 'N/A';
    const eduDistrict = teacher?.educationalDistrict || 'N/A';
    const subdistrict = teacher?.subdistrict || 'N/A';

    return [
        '========================================',
        'ஆசிரியர் விவரங்கள் / Teacher Details',
        '========================================',
        `ஆசிரியர் பெயர் (Teacher Name) : ${name}`,
        `பென் நம்பர் (PEN Number)       : ${pen}`,
        `பதவி (Designation)            : ${designation}`,
        `பள்ளி பெயர் (School Name)     : ${school}`,
        `மொபைல் எண் (Mobile)          : ${mobile}`,
        `இமெயில் (Email)              : ${email}`,
        `மாவட்டம் (District)           : ${district}`,
        `கல்வி மாவட்டம் (Edu District)  : ${eduDistrict}`,
        `உப மாவட்டம் (Sub-District)    : ${subdistrict}`,
        '----------------------------------------',
        `Exam    : ${bp.examTerm} (${bp.academicYear || getCurrentAcademicYear()})`,
        `Class   : ${formatStandardClassFolder(bp.classLevel)}`,
        `Subject : ${bp.subject}`,
        `Set     : ${formatStandardSetFolder(bp)} (${bp.questionPaperTypeName || 'Standard'})`,
        '========================================',
        '',
    ].join('\n');
};
