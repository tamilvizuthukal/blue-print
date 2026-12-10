import { BlueprintItem, Curriculum, QuestionPaperType as PaperType, QuestionPatternSection as PaperSection } from '../types';
import { analyzeSubUnitBalance } from './subUnitBalancer';

export interface StrategyGuideEntry {
  code: string;
  title: string;
  severity: 'error' | 'warning' | 'tip';
  whyItHappens: string;
  howToFix: string;
  strategy: string;
}

/**
 * Structured Tamil knowledge base for Blueprint Matrix errors, over-weightage,
 * section mismatches, internal choice (OR), and redistribution strategies.
 */
export const MATRIX_STRATEGY_DATASET: Record<string, StrategyGuideEntry> = {
  SECTION_MARK_MISMATCH: {
    code: 'SECTION_MARK_MISMATCH',
    title: 'மதிப்பெண் பிரிவு பொருந்தவில்லை (Wrong Mark Section)',
    severity: 'error',
    whyItHappens: 'ஒரு மதிப்பெண் பிரிவிலிருந்து (எ.கா. 1M அல்லது 2M) வினாவை வேறொரு மதிப்பெண் பிரிவிற்கு (எ.கா. 3M) இழுத்துப் போடும்போது மதிப்பெண் மதிப்பு பொருந்தாது.',
    howToFix: 'ஒவ்வொரு வினாவையும் அதன் சொந்த மதிப்பெண் நெடுவரிசையில் (1M -> 1M, 3M -> 3M) உள்ள வேறு அலகு/துணைப்பாடத்திற்கு மட்டுமே நகர்த்தவும்.',
    strategy: 'அலகின் மதிப்பெண்ணை மாற்ற வேண்டுமானால், இரு அலகுகளுக்கு இடையே சம மதிப்பெண் வினாக்களைப் பரிமாற்றம் (Swap) செய்யவும்.',
  },
  SECTION_CAPACITY_EXCEEDED: {
    code: 'SECTION_CAPACITY_EXCEEDED',
    title: 'பிரிவின் அதிகபட்ச மதிப்பெண் / வினா எண்ணிக்கை நிரம்பியது',
    severity: 'error',
    whyItHappens: 'குறிப்பிட்ட மதிப்பெண் பிரிவிற்கு (எ.கா. 3M பிரிவு) அனுமதிக்கப்பட்ட அதிகபட்ச வினாக்கள் மற்றும் மதிப்பெண் ஏற்கனவே முழுமையாக உள்ளன.',
    howToFix: 'கூடுதலாக உள்ள வினாவை நீக்கவும் அல்லது அந்தப் பிரிவின் அனுமதிக்கப்பட்ட எண்ணிக்கைக்குள் இருக்குமாறு அமைக்கவும்.',
    strategy: 'புதிய வினாவைச் சேர்ப்பதற்கு முன், அதே மதிப்பெண் பிரிவில் உள்ள வேறொரு அலகின் வினாவை நீக்கவும் அல்லது நகர்த்தவும்.',
  },
  SECTION_COUNT_SHORTAGE: {
    code: 'SECTION_COUNT_SHORTAGE',
    title: 'மதிப்பெண் பிரிவில் வினாக்கள் குறைவு',
    severity: 'error',
    whyItHappens: 'Paper Type விதிப்படி இந்த மதிப்பெண் பிரிவில் இருக்க வேண்டிய அனைத்து வினாக்களும் இன்னும் சேர்க்கப்படவில்லை.',
    howToFix: 'குறைவாக உள்ள மதிப்பெண் பிரிவில் "+" பொத்தானை அழுத்தி மீதமுள்ள வினாக்களைச் சேர்க்கவும்.',
    strategy: 'குறைந்த வெய்டேஜ் கொண்ட துணைப்பாடங்களில் புதிய வினாக்களைச் சேர்ப்பது பாடத்திட்ட சமநிலையை மேம்படுத்தும்.',
  },
  OR_MISSING: {
    code: 'OR_MISSING',
    title: 'Internal Choice (OR) வினா இல்லை / குறைவு',
    severity: 'warning',
    whyItHappens: 'இந்த மதிப்பெண் பிரிவிற்கு Paper Type-இல் கட்டாய Internal Choice (OR) வினாக்கள் அமைக்கப்பட்டுள்ளன, ஆனால் Blueprint-இல் போதுமான OR இல்லை.',
    howToFix: 'அந்தப் பிரிவில் உள்ள ஒரு வினாவின் கார்டைத் தட்டி OR (ஆப்ஷன்) தேர்வை இயக்கவும்; மாற்று வினா (Option B) அதே அலகின் வேறு துணைப்பாடத்தில் இருக்குமாறு அமைக்கவும்.',
    strategy: 'குறைவான வெய்டேஜ் கொண்ட அலகுகளில் OR வினாக்களை அமைத்தால் துணைப்பாடப் பரவல் சிறப்பாக இருக்கும்.',
  },
  OR_EXCESS: {
    code: 'OR_EXCESS',
    title: 'Internal Choice (OR) வரம்பை மீறியுள்ளது',
    severity: 'error',
    whyItHappens: 'ஒரு மதிப்பெண் பிரிவிற்கு அனுமதிக்கப்பட்ட OR எண்ணிக்கையை விட அதிக வினாக்களுக்கு OR இயக்கப்பட்டுள்ளது.',
    howToFix: 'கூடுதலாக உள்ள வினாக்களில் OR தேர்வை அணைக்கவும் (Disable).',
    strategy: 'ஒவ்வொரு பிரிவின் தலைப்பிலும் காட்டப்படும் (OR: X) வரம்பிற்குள் மட்டும் OR அமைக்கவும்.',
  },
  UNIT_OVERWEIGHT: {
    code: 'UNIT_OVERWEIGHT',
    title: 'அலகில் அதிக வெய்டேஜ் (Over-weightage)',
    severity: 'error',
    whyItHappens: 'ஒரு அலகிற்கு Weightage Config-இல் ஒதுக்கப்பட்ட மதிப்பெண்ணை விட அதிக மதிப்பெண் வினாக்கள் அந்த அலகில் வைக்கப்பட்டுள்ளன.',
    howToFix: 'இந்த அலகிலிருந்து அதிகப்படியான மதிப்பெண்ணுக்குச் சமமான வினாவை, குறைந்த வெய்டேஜ் உள்ள வேறொரு அலகிற்கு அதே மதிப்பெண் பிரிவில் நகர்த்தவும்.',
    strategy: 'எடுத்துக்காட்டாக +3M அதிகம் இருந்தால், இந்த அலகின் 3M வினாவை -3M குறைவாக உள்ள அலகிற்கு Drag & Drop செய்யவும்.',
  },
  UNIT_UNDERWEIGHT: {
    code: 'UNIT_UNDERWEIGHT',
    title: 'அலகில் குறைந்த வெய்டேஜ் (Under-weightage)',
    severity: 'error',
    whyItHappens: 'இந்த அலகிற்கு Weightage Config-இல் நிர்ணயிக்கப்பட்ட இலக்கு மதிப்பெண்ணை விடக் குறைவான மதிப்பெண்களே ஒதுக்கப்பட்டுள்ளன.',
    howToFix: 'அதிக வெய்டேஜ் உள்ள அலகிலிருந்து அதே மதிப்பெண் பிரிவு வினாவை இங்கே நகர்த்தவும் அல்லது புதிய வினா சேர்க்கவும்.',
    strategy: 'அலகின் இலக்கு மதிப்பெண்ணை அடைய அனுமதிக்கப்பட்ட வினா Combo-வைப் பார்த்து பகிரவும்.',
  },
  SUBUNIT_EMPTY: {
    code: 'SUBUNIT_EMPTY',
    title: 'துணைப்பாடத்திற்கு மதிப்பெண் இல்லை (0M)',
    severity: 'warning',
    whyItHappens: 'ஒரு அலகின் அனைத்து வினாக்களும் மற்ற துணைப்பாடங்களில் மட்டும் குவிக்கப்பட்டுள்ளன; இந்தத் துணைப்பாடத்தில் ஒரு வினா கூட இல்லை.',
    howToFix: 'அதே அலகின் அதிக மதிப்பெண் கொண்ட துணைப்பாடத்திலிருந்து ஒரு வினாவை இந்தத் துணைப்பாடத்திற்கு Drag & Drop செய்யவும்.',
    strategy: 'அலகு மொத்த மதிப்பெண் மாறாமல் துணைப்பாடங்களுக்கிடையே சமநிலையைப் பாதுகாக்க ஒரே அலகிற்குள் நகர்த்துவதே சிறந்த வழி.',
  },
  SUBUNIT_OVERCONCENTRATED: {
    code: 'SUBUNIT_OVERCONCENTRATED',
    title: 'ஒரே துணைப்பாடத்தில் அதிக வெய்டேஜ் குவிப்பு',
    severity: 'warning',
    whyItHappens: 'ஒரே அலகின் மதிப்பெண்கள் ஒரு துணைப்பாடத்தில் குவிந்துள்ளன; அதே அலகின் மற்ற துணைப்பாடங்களுக்கு மாற்றினால் இன்னும் சமநிலையாக இருக்கும்.',
    howToFix: 'பரிந்துரைக்கப்படும் முழு-மதிப்பெண் பகிர்வைப் பயன்படுத்தி, குறிப்பிட்ட வினாக்களை மற்ற துணைப்பாடங்களுக்கு நகர்த்தவும்.',
    strategy: 'மதிப்பெண்கள் முழு எண்களாக மட்டுமே இருக்கும். 8M-ஐ 3+3+2, 5+2+1, 6+1+1 எனப் பிரிக்கலாம்; 2.7M வீதம் போன்ற பகுதி மதிப்பெண் சாத்தியமில்லை. அதனால் பரிந்துரை எப்போதும் உண்மையில் உள்ள வினா மதிப்பெண்களின் அடிப்படையில் இருக்க வேண்டும்.',
  },
  KL_DEVIATION: {
    code: 'KL_DEVIATION',
    title: "Bloom's அறிவு நிலை (30% / 50% / 20%) வேறுபாடு",
    severity: 'error',
    whyItHappens: 'Basic (30%), Average (50%), Profound (20%) ஆகியவற்றின் மொத்த மதிப்பெண் இலக்கிலிருந்து மாறுபட்டுள்ளது.',
    howToFix: 'வினா கார்டில் உள்ள B / A / P நிலைகளை மாற்றவும் அல்லது "Auto-Fill / Reset" பயன்படுத்தித் துல்லியமான 30/50/20 பகிர்வைப் பெறவும்.',
    strategy: '1M/2M வினாக்களில் Basic-ஐயும், 3M-இல் Average-ஐயும், 4M-6M வினாக்களில் Profound-ஐயும் சமநிலைப்படுத்துவது எளிது.',
  },
  SR_FORMAT_WEIGHTAGE_10: {
    code: 'SR_FORMAT_WEIGHTAGE_10',
    title: 'SR1 + SR2 வடிவமைப்பு 10% விதி',
    severity: 'error',
    whyItHappens: 'SR1 (MCI) மற்றும் SR2 (MI) வகை வினாக்களின் மொத்த மதிப்பெண், மொத்த வினாத்தாள் மதிப்பெண்ணில் 10% ஆக இல்லை.',
    howToFix: '1M வினாக்களில் தேவையான எண்ணிக்கையை மட்டும் SR1/SR2 ஆகவும், மீதியை CRS1 (VSA) ஆகவும் அமைக்கவும் (அல்லது Reset அழுத்தவும்).',
    strategy: '40M தேர்வில் 4M-க்கும், 50M தேர்வில் 5M-க்கும், 80M தேர்வில் 8M-க்கும் SR1/SR2 இருக்க வேண்டும்.',
  },
  UNIT_BALANCE: {
    code: 'UNIT_BALANCE',
    title: 'அலகின் மதிப்பெண் இலக்கிலிருந்து மாறுபட்டுள்ளது',
    severity: 'error',
    whyItHappens: 'அலகிற்கு ஒதுக்கப்பட்ட Weightage % இலக்கிற்கும் (மார்க் ரவுண்ட் அடிப்படையில்) தற்போதுள்ள வினாக்களின் மொத்த மதிப்பெண்ணுக்கும் வேறுபாடு உள்ளது.',
    howToFix: 'அதிக மதிப்பெண் உள்ள அலகிலிருந்து அதே மதிப்பெண் பிரிவு வினாவை குறைவாக உள்ள அலகிற்கு Drag & Drop செய்யவும்; அல்லது Reset அழுத்தவும்.',
    strategy: '8M இலக்கிற்கு 5+3, 6+2, 3+3+2, 5+2+1 போன்ற எந்த முழு எண் (round mark) காம்பினேஷனும் செல்லுபடியாகும்.',
  },
  UNIT_COMBO: {
    code: 'UNIT_COMBO',
    title: 'அலகின் வினா பிரிவு பங்கீடு பொருந்தவில்லை',
    severity: 'error',
    whyItHappens: 'தற்போதுள்ள வினா பிரிவுகளின் (1M, 2M, 3M...) எண்ணிக்கை Paper Type வரம்பையோ அலகின் இலக்கு மதிப்பெண்ணையோ பூர்த்தி செய்யவில்லை.',
    howToFix: 'அனுமதிக்கப்பட்ட Combo பட்டியலிலிருந்து ஒரு காம்பினேஷனைப் பின்பற்றி வினாக்களை மாற்றவும் அல்லது Reset செய்யவும்.',
    strategy: 'அலகின் இலக்கு மதிப்பெண்ணை அடைய 5+3, 6+2, 3+3+2, 5+2+1 போன்ற பல காம்பினேஷன்களைப் பயன்படுத்தலாம்.',
  },
  TOTAL_MISMATCH: {
    code: 'TOTAL_MISMATCH',
    title: 'மொத்த மதிப்பெண் பொருந்தவில்லை',
    severity: 'error',
    whyItHappens: 'Blueprint-இல் உள்ள அனைத்து வினாக்களின் கூட்டுத்தொகை Paper Type மொத்த மதிப்பெண்ணுடன் சமமாக இல்லை.',
    howToFix: 'குறைவாக உள்ள பிரிவில் "+" மூலம் வினா சேர்க்கவும் அல்லது கூடுதல் வினாவை நீக்கவும்; அல்லது Reset அழுத்தவும்.',
    strategy: 'ஒவ்வொரு பிரிவின் (1M, 2M, 3M...) வினா எண்ணிக்கை Paper Type தலைப்பிற்கு ஏற்ப உள்ளதா எனச் சரிபார்க்கவும்.',
  },
  AT_OR_UNIT_EXCESS: {
    code: 'AT_OR_UNIT_EXCESS',
    title: 'AT பருவத்தில் ஒரே அலகில் அதிக OR வினாக்கள்',
    severity: 'error',
    whyItHappens: 'மூன்றாம் பருவம் (AT) விதிப்படி ஒரு அலகில் அதிகபட்சம் 1 Internal Choice (OR) வினா மட்டுமே இருக்க வேண்டும்.',
    howToFix: 'கூடுதல் OR வினாவை வேறு அலகில் உள்ள அதே மதிப்பெண் பிரிவு வினாவிற்கு மாற்றவும் (அல்லது Reset செய்யவும்).',
    strategy: 'AT தேர்வில் OR வினாக்களை குறைந்தது 3 வெவ்வேறு அலகுகளில் தலா 1 வீதம் பகிர்ந்து அமைக்கவும்.',
  },
  AT_OR_SPREAD_INSUFFICIENT: {
    code: 'AT_OR_SPREAD_INSUFFICIENT',
    title: 'AT பருவத்தில் OR வினா பரவல் போதாது',
    severity: 'warning',
    whyItHappens: 'AT பருவத்தில் OR வினாக்கள் 3-க்கும் குறைவான அலகுகளில் மட்டுமே அமைக்கப்பட்டுள்ளன.',
    howToFix: 'குறைந்தது 3 வெவ்வேறு அலகுகளில் OR வினாக்கள் வருமாறு மாற்றி அமைக்கவும்.',
    strategy: 'ஒவ்வொரு மதிப்பெண் பிரிவின் OR வினாவையும் வெவ்வேறு அலகுகளில் வைப்பது சிறந்த பரவலைத் தரும்.',
  },
  BT_OR_SUBUNIT_EXCESS: {
    code: 'BT_OR_SUBUNIT_EXCESS',
    title: 'BT பருவத்தில் ஒரே துணைப்பாடத்தில் அதிக OR வினாக்கள்',
    severity: 'error',
    whyItHappens: 'BT பருவத்தில் ஒரு துணைப்பாடத்தில் அதிகபட்சம் 1 OR வினா மட்டுமே இருக்க வேண்டும்.',
    howToFix: 'கூடுதல் OR வினாவை அதே அலகின் வேறு துணைப்பாடத்தில் உள்ள வினாவிற்கு மாற்றவும்.',
    strategy: 'ஒவ்வொரு OR வினாவின் Option A மற்றும் Option B வெவ்வேறு துணைப்பாடங்களில் இருக்குமாறு அமைக்கவும்.',
  },
  OR_CROSS_UNIT: {
    code: 'OR_CROSS_UNIT',
    title: 'OR வினாவின் Option A மற்றும் B வெவ்வேறு அலகுகளில் உள்ளன',
    severity: 'error',
    whyItHappens: 'Internal Choice (OR) வினாவின் மாற்று வினா (Option B) வேறு அலகிற்கு நகர்த்தப்பட்டுள்ளது.',
    howToFix: 'Option B கார்டை Option A உள்ள அதே அலகின் வேறொரு துணைப்பாடத்திற்கு Drag & Drop செய்யவும்.',
    strategy: 'OR வினாக்கள் எப்போதும் ஒரே அலகிற்குள் மட்டுமே அமைய வேண்டும்.',
  },
  OPTION_KL_MISMATCH: {
    code: 'OPTION_KL_MISMATCH',
    title: 'OR வினாவின் Option A மற்றும் B அறிவு நிலை வேறுபடுகிறது',
    severity: 'error',
    whyItHappens: 'ஒரு OR வினாவின் Option A (எ.கா. Basic) மற்றும் Option B (எ.கா. Average) வெவ்வேறு Knowledge Level-இல் உள்ளன.',
    howToFix: 'வினா கார்டைத் திறந்து Option A மற்றும் B இரண்டிற்கும் ஒரே Knowledge Level (B/A/P) தேர்ந்தெடுக்கவும்.',
    strategy: 'மதிப்பீட்டுச் சமநிலைக்கு OR ஜோடி வினாக்கள் ஒரே அறிவு நிலையில் இருப்பது அவசியம்.',
  },
  KL_MISSING: {
    code: 'KL_MISSING',
    title: 'ஒரு அறிவு நிலை (Basic/Average/Profound) வினாக்கள் இல்லை',
    severity: 'error',
    whyItHappens: '30% Basic, 50% Average, 20% Profound விதிப்படி ஒரு பிரிவில் 0M மட்டுமே உள்ளது.',
    howToFix: 'சில வினாக்களின் B / A / P நிலையை மாற்றி இலக்கு மதிப்பெண்ணை அடையவும் அல்லது Reset அழுத்தவும்.',
    strategy: '1M/2M வினாக்களை Basic-ஆகவும், 3M-ஐ Average-ஆகவும், 4M-6M-ஐ Profound-ஆகவும் பிரிப்பது எளிது.',
  },
  SECTION_OVERWEIGHT: {
    code: 'SECTION_OVERWEIGHT',
    title: 'ஒரே மதிப்பெண் பிரிவில் 50%-க்கு மேல் குவிப்பு',
    severity: 'warning',
    whyItHappens: 'Paper Type-இன் படி ஒரு குறிப்பிட்ட மதிப்பெண் பிரிவில் மொத்த மதிப்பெண்ணின் பாதிக்கு மேல் உள்ளது.',
    howToFix: 'இது Paper Type அமைப்பைப் பொறுத்தது; தேவைப்பட்டால் Paper Type Settings-இல் பிரிவுகளைச் சமப்படுத்தலாம்.',
    strategy: 'வினாத்தாள் வடிவமைப்பில் 1M, 2M, 3M, 4M-6M பிரிவுகளுக்குச் சீரான பங்கீடு இருப்பது சிறந்தது.',
  },
};

export interface DropValidationResult {
  allowed: boolean;
  title?: string;
  message?: string;
  strategyTip?: string;
}

/**
 * Validates whether dragging an item into a target (unitId, subUnitId, sectionId) is permitted.
 * Blocks cross-mark-section drops and OR cross-unit drops with explicit Tamil alerts.
 */
export function validateMatrixDrop(params: {
  item: BlueprintItem;
  isOptionB: boolean;
  targetUnitId: string;
  targetSectionId: string;
  sections: PaperSection[];
  allItems: BlueprintItem[];
}): DropValidationResult {
  const { item, isOptionB, targetUnitId, targetSectionId, sections, allItems } = params;

  if (isOptionB && item.unitId !== targetUnitId) {
    return {
      allowed: false,
      title: 'ஆ வினாவை மட்டும் யூனிட் மாற்ற முடியாது!',
      message:
        'ஆ (Option B) வினாவை மட்டும் வேறு அலகிற்கு (Unit) மாற்ற முடியாது. அ (Option A) வினாவை மாற்றினால் அ மற்றும் ஆ இரண்டும் ஒரே நேரத்தில் அந்த அலகிற்கு மாறும்.',
      strategyTip: MATRIX_STRATEGY_DATASET.OR_MISSING.strategy,
    };
  }

  if (item.sectionId && item.sectionId !== targetSectionId) {
    const sourceSection = sections.find(s => s.id === item.sectionId);
    const targetSection = sections.find(s => s.id === targetSectionId);
    const targetMarks = targetSection?.marks ?? '?';
    const sourceMarks = sourceSection?.marks ?? item.marksPerQuestion;

    if (targetSection) {
      const targetCurrentCount = allItems
        .filter(i => i.sectionId === targetSection.id)
        .reduce((sum, i) => sum + (i.questionCount || 1), 0);
      const targetCurrentMarks = allItems
        .filter(i => i.sectionId === targetSection.id)
        .reduce((sum, i) => sum + (i.totalMarks || 0), 0);
      const targetMaxMarks = targetSection.marks * targetSection.count;

      if (targetCurrentCount >= targetSection.count || targetCurrentMarks >= targetMaxMarks) {
        return {
          allowed: false,
          title: `${targetMarks} மதிப்பெண் பிரிவு நிரம்பி உள்ளது!`,
          message: `${sourceMarks} மதிப்பெண் வினாவை ${targetMarks} மதிப்பெண் பிரிவில் அமைக்க முடியாது. ${targetMarks} மதிப்பெண் பிரிவிற்கான அதிகபட்ச மதிப்பெண் (${targetMaxMarks}M / ${targetSection.count} வினாக்கள்) ஏற்கனவே உள்ளது.`,
          strategyTip: MATRIX_STRATEGY_DATASET.SECTION_CAPACITY_EXCEEDED.strategy,
        };
      }
    }

    return {
      allowed: false,
      title: 'மதிப்பெண் பிரிவை மாற்ற முடியாது!',
      message: `${sourceMarks} மதிப்பெண் வினாவை ${targetMarks} மதிப்பெண் பிரிவில் டிராக் & டிராப் செய்ய முடியாது. அதே ${sourceMarks} மதிப்பெண் பிரிவிற்குள் வேறு யூனிட் அல்லது சப்யூனிட்டிற்கு மட்டும் நகர்த்தவும்.`,
      strategyTip: MATRIX_STRATEGY_DATASET.SECTION_MARK_MISMATCH.strategy,
    };
  }

  return { allowed: true };
}

export interface SubUnitConcentrationAlert {
  unitId: string;
  unitNumber: number;
  unitName: string;
  subUnitId: string;
  subUnitName: string;
  marks: number;
  unitTotal: number;
  sharePct: number;
  idealPerSubUnit: number;
  lowSiblingNames: string[];
  politeMessage: string;
  /** Best achievable whole-mark load for each sub-unit. */
  suggestedDistribution: { subUnitId: string; subUnitName: string; marks: number }[];
  /** Questions to move (with question labels) to reach that distribution. */
  suggestedMoves: string[];
  bestMaxMarks: number;
}

export function detectSubUnitOverConcentration(
  curriculum: Curriculum,
  items: BlueprintItem[],
  paperTotalMarks?: number
): SubUnitConcentrationAlert[] {
  const alerts: SubUnitConcentrationAlert[] = [];
  const totalPaperMarks = paperTotalMarks && paperTotalMarks > 0
    ? paperTotalMarks
    : items.reduce((s, i) => s + i.totalMarks, 0);

  for (const unit of curriculum.units) {
    if (unit.subUnits.length < 2) continue;
    // Only the primary (Option A) placement defines the sub-unit balance.
    // An internal-choice B question is an alternative, not an extra question.
    const unitItems = items.filter(i => i.unitId === unit.id && Number(i.totalMarks) > 0);
    const unitTotal = unitItems.reduce((s, i) => s + i.totalMarks, 0);
    if (unitTotal <= 0) continue;

    // Exempt low-weightage units (<= 12% of total paper, <= 4M, or only 1 question).
    const unitPaperPct = totalPaperMarks > 0 ? (unitTotal / totalPaperMarks) * 100 : 100;
    if (unitItems.length <= 1 || unitTotal <= 4 || unitPaperPct <= 12) continue;

    const subIndexById = new Map(unit.subUnits.map((su, index) => [su.id, index]));
    const analysis = analyzeSubUnitBalance(
      unitItems.map(item => ({
        marks: Number(item.totalMarks) || 0,
        bin: subIndexById.get(item.subUnitId) ?? 0,
        id: item.id,
        label: item.qNo ? `${item.qNo} (${item.totalMarks}M)` : `${item.totalMarks}M வினா`,
      })),
      unit.subUnits.length,
      { randomize: false }
    );

    // The current distribution is already the best whole-mark distribution.
    if (analysis.balanced) continue;

    const currentDistribution = unit.subUnits.map((su, index) => ({
      subUnitId: su.id,
      subUnitName: su.name,
      marks: analysis.currentLoads[index] || 0,
    }));
    const suggestedDistribution = unit.subUnits.map((su, index) => ({
      subUnitId: su.id,
      subUnitName: su.name,
      marks: analysis.bestLoads[index] || 0,
    }));
    const suggestedText = suggestedDistribution.map(entry => `${entry.subUnitName} ${entry.marks}M`).join(' + ');
    const suggestedMoves = analysis.moves.map(move => {
      const fromName = unit.subUnits[move.fromBin]?.name || '';
      const toName = unit.subUnits[move.toBin]?.name || '';
      return `${move.label || `${move.marks}M வினா`}: "${fromName}" → "${toName}"`;
    });

    for (const binIndex of analysis.overfullBins) {
      const su = unit.subUnits[binIndex];
      const marks = analysis.currentLoads[binIndex] || 0;
      const sharePct = Math.round((marks / unitTotal) * 100);
      const lowSiblings = currentDistribution.filter(
        entry => entry.subUnitId !== su.id && entry.marks < analysis.bestLoads[unit.subUnits.findIndex(s => s.id === entry.subUnitId)]
      );
      const relevantMoves = analysis.moves.filter(move => move.fromBin === binIndex);
      const moveHint = (relevantMoves.length > 0 ? relevantMoves : analysis.moves)
        .map(move => {
          const fromName = unit.subUnits[move.fromBin]?.name || '';
          const toName = unit.subUnits[move.toBin]?.name || '';
          return `${move.label || `${move.marks}M வினா`}: "${fromName}" → "${toName}"`;
        })
        .join('; ');

      alerts.push({
        unitId: unit.id,
        unitNumber: unit.unitNumber,
        unitName: unit.name,
        subUnitId: su.id,
        subUnitName: su.name,
        marks,
        unitTotal,
        sharePct,
        idealPerSubUnit: analysis.bestMaxLoad,
        lowSiblingNames: lowSiblings.map(entry => entry.subUnitName),
        suggestedDistribution,
        suggestedMoves,
        bestMaxMarks: analysis.bestMaxLoad,
        politeMessage: `தயவுசெய்து கவனிக்கவும் — அலகு ${unit.unitNumber}-இன் "${su.name}" துணைப்பாடத்தில் ${marks}M (${sharePct}%) உள்ளது. இந்த அலகின் வினா மதிப்பெண்களில் முழுமையாகச் சாத்தியமான அதிகபட்சம் ${analysis.bestMaxLoad}M. பரிந்துரை: ${suggestedText}.${moveHint ? ` செய்ய வேண்டியது: ${moveHint}.` : ''}`,
      });
    }
  }
  return alerts;
}
