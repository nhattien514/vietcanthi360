// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import type {
  Bundle,
  CodeableConcept,
  Coding,
  ElementDefinition,
  Reference,
  Resource,
  ResourceType,
  SearchParameter,
  StructureDefinition,
} from '@medplum/fhirtypes';
import { formatHumanName } from './format';
import type { SearchParameterDetails } from './search/details';
import type { InternalSchemaElement, InternalTypeSchema } from './typeschema/types';
import { getAllDataTypes, tryGetDataType } from './typeschema/types';
import { capitalize, EMPTY, getReferenceString, isResourceWithId } from './utils';

export type TypeName<T> = T extends string
  ? 'string'
  : T extends number
    ? 'number'
    : T extends boolean
      ? 'boolean'
      : T extends undefined
        ? 'undefined'
        : 'object';

export interface TypedValue {
  readonly type: string;
  readonly value: any;
}

/**
 * List of property types.
 * http://www.hl7.org/fhir/R4/valueset-defined-types.html
 * The list here includes additions found from StructureDefinition resources.
 */
export const PropertyType = {
  Address: 'Address',
  Age: 'Age',
  Annotation: 'Annotation',
  Attachment: 'Attachment',
  BackboneElement: 'BackboneElement',
  CodeableConcept: 'CodeableConcept',
  Coding: 'Coding',
  ContactDetail: 'ContactDetail',
  ContactPoint: 'ContactPoint',
  Contributor: 'Contributor',
  Count: 'Count',
  DataRequirement: 'DataRequirement',
  Distance: 'Distance',
  Dosage: 'Dosage',
  Duration: 'Duration',
  Element: 'Element',
  ElementDefinition: 'ElementDefinition',
  Expression: 'Expression',
  Extension: 'Extension',
  HumanName: 'HumanName',
  Identifier: 'Identifier',
  MarketingStatus: 'MarketingStatus',
  Meta: 'Meta',
  Money: 'Money',
  MoneyQuantity: 'MoneyQuantity',
  Narrative: 'Narrative',
  ParameterDefinition: 'ParameterDefinition',
  Period: 'Period',
  Population: 'Population',
  ProdCharacteristic: 'ProdCharacteristic',
  ProductShelfLife: 'ProductShelfLife',
  Quantity: 'Quantity',
  Range: 'Range',
  Ratio: 'Ratio',
  Reference: 'Reference',
  RelatedArtifact: 'RelatedArtifact',
  SampledData: 'SampledData',
  Signature: 'Signature',
  SimpleQuantity: 'SimpleQuantity',
  SubstanceAmount: 'SubstanceAmount',
  SystemString: 'http://hl7.org/fhirpath/System.String',
  Timing: 'Timing',
  TriggerDefinition: 'TriggerDefinition',
  UsageContext: 'UsageContext',
  base64Binary: 'base64Binary',
  boolean: 'boolean',
  canonical: 'canonical',
  code: 'code',
  date: 'date',
  dateTime: 'dateTime',
  decimal: 'decimal',
  id: 'id',
  instant: 'instant',
  integer: 'integer',
  markdown: 'markdown',
  oid: 'oid',
  positiveInt: 'positiveInt',
  string: 'string',
  time: 'time',
  unsignedInt: 'unsignedInt',
  uri: 'uri',
  url: 'url',
  uuid: 'uuid',
  xhtml: 'xhtml',
} as const;

/**
 * An IndexedStructureDefinition is a lookup-optimized version of a StructureDefinition.
 *
 * StructureDefinition resources contain schema information for other resource types.
 * These schemas can be used to automatically generate user interface elements for
 * resources.
 *
 * However, a StructureDefinition resource is not optimized for realtime lookups.  All
 * resource types, sub types, and property definitions are stored in a flat array of
 * ElementDefinition objects.  Therefore, to lookup the schema for a property (i.e., "Patient.name")
 * requires a linear scan of all ElementDefinition objects
 *
 * A StructureDefinition resource contains information about one or more types.
 * For example, the "Patient" StructureDefinition includes "Patient", "Patient_Contact",
 * "Patient_Communication", and "Patient_Link".  This is inefficient.
 *
 * Instead, we create an indexed version of the StructureDefinition, called IndexedStructureDefinition.
 * In an IndexedStructureDefinition, retrieving a property definition is a hashtable lookup.
 *
 * The hierarchy is:
 *   IndexedStructureDefinition - top level for one resource type
 *   TypeSchema - one per resource type and all contained BackboneElements
 *   PropertySchema - one per property/field
 */
export interface IndexedStructureDefinition {
  types: Record<string, TypeInfo>;
}

/**
 * An indexed TypeSchema.
 *
 * Example:  The IndexedStructureDefinition for "Patient" would include the following TypeSchemas:
 *   1) Patient
 *   2) Patient_Contact
 *   3) Patient_Communication
 *   4) Patient_Link
 */
export interface TypeInfo {
  searchParams?: Record<string, SearchParameter>;
  searchParamsDetails?: Record<string, SearchParameterDetails>;
}

/**
 * Indexes a bundle of SearchParameter resources for faster lookup.
 * @param bundle - A FHIR bundle SearchParameter resources.
 * @see {@link IndexedStructureDefinition} for more details on indexed StructureDefinitions.
 */
export function indexSearchParameterBundle(bundle: Bundle<SearchParameter>): void {
  for (const entry of bundle.entry ?? EMPTY) {
    const resource = entry.resource as SearchParameter;
    if (resource.resourceType === 'SearchParameter') {
      indexSearchParameter(resource);
    }
  }
}

export function indexDefaultSearchParameters(bundle: StructureDefinition[] | Bundle): void {
  const maybeSDs = Array.isArray(bundle) ? bundle : (bundle.entry?.map((e) => e.resource) ?? []);
  for (const sd of maybeSDs) {
    if (sd?.resourceType === 'StructureDefinition' && sd.kind === 'resource') {
      getOrInitTypeSchema(sd.type);
    }
  }
}

function getOrInitTypeSchema(resourceType: string): TypeInfo {
  let typeSchema = globalSchema.types[resourceType];
  if (!typeSchema) {
    typeSchema = {
      searchParamsDetails: {},
    } as TypeInfo;
    globalSchema.types[resourceType] = typeSchema;
  }

  // Binary has no search parameters; not even those inherited from Resource
  if (!typeSchema.searchParams && resourceType !== 'Binary') {
    typeSchema.searchParams = {
      _id: {
        base: [resourceType],
        code: '_id',
        type: 'token',
        expression: resourceType + '.id',
      } as SearchParameter,
      _lastUpdated: {
        base: [resourceType],
        code: '_lastUpdated',
        type: 'date',
        expression: resourceType + '.meta.lastUpdated',
      } as SearchParameter,
      _compartment: {
        base: [resourceType],
        code: '_compartment',
        type: 'reference',
        expression: resourceType + '.meta.compartment',
      } as SearchParameter,
      _profile: {
        base: [resourceType],
        code: '_profile',
        type: 'uri',
        expression: resourceType + '.meta.profile',
      } as SearchParameter,
      _security: {
        base: [resourceType],
        code: '_security',
        type: 'token',
        expression: resourceType + '.meta.security',
      } as SearchParameter,
      _source: {
        base: [resourceType],
        code: '_source',
        type: 'uri',
        expression: resourceType + '.meta.source',
      } as SearchParameter,
      _tag: {
        base: [resourceType],
        code: '_tag',
        type: 'token',
        expression: resourceType + '.meta.tag',
      } as SearchParameter,
    };
  }

  return typeSchema;
}

/**
 * Indexes a SearchParameter resource for fast lookup.
 * Indexes by SearchParameter.code, which is the query string parameter name.
 * @param searchParam - The SearchParameter resource.
 * @see {@link IndexedStructureDefinition} for more details on indexed StructureDefinitions.
 */
export function indexSearchParameter(searchParam: SearchParameter): void {
  for (const resourceType of searchParam.base ?? EMPTY) {
    const typeSchema = getOrInitTypeSchema(resourceType);

    if (!typeSchema.searchParams) {
      typeSchema.searchParams = {};
    }

    typeSchema.searchParams[searchParam.code] = searchParam;
  }
}

/**
 * Returns the type name for an ElementDefinition.
 * @param elementDefinition - The element definition.
 * @returns The Medplum type name.
 */
export function getElementDefinitionTypeName(elementDefinition: ElementDefinition): string {
  const code = elementDefinition.type?.[0]?.code as string;
  return code === 'BackboneElement' || code === 'Element'
    ? buildTypeName((elementDefinition.base?.path ?? elementDefinition.path)?.split('.'))
    : code;
}

export function buildTypeName(components: string[]): string {
  if (components.length === 1) {
    return components[0];
  }
  return components.map(capitalize).join('');
}

/**
 * Returns true if the type schema is a non-abstract FHIR resource.
 * @param typeSchema - The type schema to check.
 * @returns True if the type schema is a non-abstract FHIR resource.
 */
export function isResourceTypeSchema(typeSchema: InternalTypeSchema): boolean {
  return typeSchema.kind === 'resource' && typeSchema.name !== 'Resource' && typeSchema.name !== 'DomainResource';
}

/**
 * Returns an array of all resource types.
 * Note that this is based on globalSchema, and will only return resource types that are currently in memory.
 * @returns An array of all resource types.
 */
export function getResourceTypes(): ResourceType[] {
  return Object.values(getAllDataTypes())
    .filter(isResourceTypeSchema)
    .map((schema) => schema.name as ResourceType);
}

/**
 * Returns the search parameters for the resource type indexed by search code.
 * @param resourceType - The resource type.
 * @returns The search parameters for the resource type indexed by search code.
 */
export function getSearchParameters(resourceType: string): Record<string, SearchParameter> | undefined {
  return globalSchema.types[resourceType]?.searchParams;
}

/**
 * Returns a search parameter for a resource type by search code.
 * @param resourceType - The FHIR resource type.
 * @param code - The search parameter code.
 * @returns The search parameter if found, otherwise undefined.
 */
export function getSearchParameter(resourceType: string, code: string): SearchParameter | undefined {
  return globalSchema.types[resourceType]?.searchParams?.[code];
}

/**
 * Returns a human friendly display name for a FHIR element definition path.
 * @param path - The FHIR element definition path.
 * @returns The best guess of the display name.
 */
export function getPathDisplayName(path: string): string {
  // Get the property name, which is the remainder after the last period
  // For example, for path "Patient.birthDate"
  // the property name is "birthDate"
  const propertyName = path.replaceAll('[x]', '').split('.').pop() as string;

  return getPropertyDisplayName(propertyName);
}

/**
 * Returns a human friendly display name for a FHIR element property or slice name
 * @param propertyName - The FHIR element property or slice name
 * @returns The best guess of the display name.
 */
export function getPropertyDisplayName(propertyName: string): string {
  let words: string[];
  // CodeQL flags the regex below for potential ReDoS (Regex Denial of Service), so limit input size
  // https://owasp.org/www-community/attacks/Regular_expression_Denial_of_Service_-_ReDoS
  if (propertyName.length < 100) {
    /*
    Split into words looking for acronyms and camelCase

    [A-Z]+(?![a-z])
    This part of the regular expression matches a sequence of one or more uppercase letters ([A-Z]+)
    but only if they are not followed by a lowercase letter. The (?![a-z]) is a negative lookahead assertion,
    meaning it checks for the absence of a lowercase letter ([a-z]) following the uppercase letters but does
    not include it in the match. This effectively captures acronyms or any series of consecutive uppercase letters.

    [A-Z]?[a-z]+
    This part matches a single, optional, uppercase letter followed by one or more lowercase letters ([a-z]+).
    This pattern is suitable for matching words in camelCase format, where a word begins with a lowercase letter
    but can optionally start with an uppercase letter (like in the middle of camelCase).

    \d+
    Matches a sequence of one or more digits into their own word
    */
    words = propertyName.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+/g) ?? [];
  } else {
    // fallback to splitting on capital letters
    words = propertyName.split(/(?=[A-Z])/);
  }

  // Capitalize the first letter of each word
  // Join together with spaces in between
  // Then normalize whitespace to single space character
  // For example, for property name "birthDate",
  // the display name is "Birth Date".
  const english = words.map(capitalizeDisplayWord).join(' ').replace('_', ' ').replaceAll(/\s+/g, ' ');
  return english;
}

// FHIR field names are kept in English as they are standard medical terminology.
// Only UI labels (menus, buttons, etc.) are translated via the i18n system.

const _fhirFieldVI: Record<string, string> = {
  // Removed: FHIR field names are kept in English as standard medical terminology.
  // This dictionary is preserved but unused for potential future reference.
  'ID': 'Mã',
  'Identifier': 'Mã định danh',
  'Active': 'Hoạt động',
  'Name': 'Tên',
  'Telecom': 'Liên hệ',
  'Address': 'Địa chỉ',
  'Gender': 'Giới tính',
  'Birth Date': 'Ngày sinh',
  'Photo': 'Ảnh',
  'Qualification': 'Bằng cấp',
  'Communication': 'Ngôn ngữ giao tiếp',
  'Text': 'Nội dung',
  'Status': 'Trạng thái',
  'Type': 'Loại',
  'Code': 'Mã',
  'Subject': 'Đối tượng',
  'Period': 'Thời gian',
  'Meta': 'Siêu dữ liệu',

  // Patient
  'Deceased Boolean': 'Đã mất',
  'Deceased Date Time': 'Ngày mất',
  'Marital Status': 'Tình trạng hôn nhân',
  'Multiple Birth Boolean': 'Sinh đôi/đa thai',
  'Multiple Birth Integer': 'Số thứ tự sinh',
  'Contact': 'Người liên hệ',
  'General Practitioner': 'Bác sĩ chính',
  'Managing Organization': 'Cơ sở quản lý',
  'Link': 'Liên kết',

  // Practitioner
  'Family': 'Họ',
  'Given': 'Tên',
  'Prefix': 'Danh xưng',
  'Suffix': 'Hậu tố',
  'Use': 'Mục đích',
  'Value': 'Giá trị',
  'System': 'Hệ thống',
  'Display': 'Hiển thị',
  'Rank': 'Thứ tự',

  // Organization
  'Alias': 'Tên khác',
  'Part Of': 'Thuộc về',
  'Endpoint': 'Điểm kết nối',

  // Encounter
  'Class': 'Loại khám',
  'Class History': 'Lịch sử loại khám',
  'Service Type': 'Loại dịch vụ',
  'Priority': 'Ưu tiên',
  'Participant': 'Người tham gia',
  'Appointment': 'Lịch hẹn',
  'Reason Code': 'Lý do khám',
  'Reason Reference': 'Tham chiếu lý do',
  'Diagnosis': 'Chẩn đoán',
  'Hospitalization': 'Nhập viện',
  'Location': 'Vị trí',
  'Service Provider': 'Cơ sở khám',
  'Length': 'Thời lượng',
  'Account': 'Tài khoản',
  'Status History': 'Lịch sử trạng thái',

  // Condition
  'Clinical Status': 'Trạng thái lâm sàng',
  'Verification Status': 'Trạng thái xác minh',
  'Category': 'Danh mục',
  'Severity': 'Mức độ',
  'Body Site': 'Vị trí cơ thể',
  'Onset Date Time': 'Thời điểm khởi phát',
  'Onset Age': 'Tuổi khởi phát',
  'Abatement Date Time': 'Thời điểm thuyên giảm',
  'Recorded Date': 'Ngày ghi nhận',
  'Recorder': 'Người ghi nhận',
  'Asserter': 'Người xác nhận',
  'Stage': 'Giai đoạn',
  'Evidence': 'Bằng chứng',
  'Note': 'Ghi chú',

  // Observation
  'Based On': 'Dựa trên',
  'Focus': 'Trọng tâm',
  'Encounter': 'Lượt khám',
  'Effective Date Time': 'Thời điểm đo',
  'Effective Period': 'Khoảng thời gian đo',
  'Issued': 'Ngày cấp',
  'Performer': 'Người thực hiện',
  'Value Quantity': 'Giá trị đo',
  'Value Codeable Concept': 'Giá trị mã',
  'Value String': 'Giá trị chuỗi',
  'Value Boolean': 'Giá trị logic',
  'Data Absent Reason': 'Lý do thiếu dữ liệu',
  'Interpretation': 'Diễn giải',
  'Reference Range': 'Phạm vi tham chiếu',
  'Component': 'Thành phần',
  'Method': 'Phương pháp',
  'Specimen': 'Mẫu bệnh phẩm',
  'Device': 'Thiết bị',

  // MedicationRequest
  'Medication Codeable Concept': 'Thuốc',
  'Medication Reference': 'Tham chiếu thuốc',
  'Requester': 'Người kê đơn',
  'Intent': 'Mục đích',
  'Authored On': 'Ngày kê đơn',
  'Dosage Instruction': 'Hướng dẫn liều dùng',
  'Dispense Request': 'Yêu cầu cấp phát',
  'Substitution': 'Thay thế thuốc',
  'Course Of Therapy Type': 'Loại liệu trình',
  'Insurance': 'Bảo hiểm',
  'Prior Authorization': 'Phê duyệt trước',
  'Group Identifier': 'Mã nhóm',
  'Reported Boolean': 'Tự báo cáo',
  'Reported Reference': 'Tham chiếu báo cáo',
  'Do Not Perform': 'Không thực hiện',
  'Performer Type': 'Loại người thực hiện',
  'Instantiates Canonical': 'Tham chiếu chuẩn',
  'Instantiates Uri': 'Tham chiếu URI',
  'Detection Issued': 'Ngày phát hiện',
  'Status Reason': 'Lý do trạng thái',
  'Detected Issue': 'Vấn đề phát hiện',
  'Event History': 'Lịch sử sự kiện',

  // Dosage (MedicationRequest.dosageInstruction)
  'Additional Instruction': 'Hướng dẫn bổ sung',
  'Timing': 'Thời gian dùng',
  'As Needed Codeable Concept': 'Điều kiện khi cần',
  'Site': 'Vị trí',
  'Route': 'Đường dùng',
  'Dose And Rate': 'Liều lượng và tốc độ',
  'Dose Quantity': 'Liều lượng',
  'Dose Range': 'Khoảng liều',
  'Rate Ratio': 'Tỷ lệ tốc độ',
  'Rate Quantity': 'Tốc độ',
  'Rate Range': 'Khoảng tốc độ',
  'Max Dose Per Period': 'Liều tối đa mỗi kỳ',
  'Max Dose Per Administration': 'Liều tối đa mỗi lần',
  'Max Dose Per Lifetime': 'Liều tối đa cả đời',
  'Sequence': 'Thứ tự',
  'As Needed': 'Khi cần',
  'Dose': 'Liều lượng',
  'Rate': 'Tốc độ',

  // CarePlan
  'Title': 'Tiêu đề',
  'Description': 'Mô tả',
  'Author': 'Tác giả',
  'Contributor': 'Người đóng góp',
  'Care Team': 'Đội chăm sóc',
  'Activity': 'Hoạt động',
  'Goal': 'Mục tiêu',
  'Addresses': 'Liên quan đến',
  'Supporting Info': 'Thông tin hỗ trợ',
  'Created': 'Ngày tạo',
  'Replaces': 'Thay thế cho',

  // Appointment
  'Service Category': 'Loại dịch vụ',
  'Specialty': 'Chuyên khoa',
  'Start': 'Bắt đầu',
  'End': 'Kết thúc',
  'Minutes Duration': 'Thời lượng (phút)',
  'Slot': 'Khung giờ',
  'Comment': 'Bình luận',
  'Patient Instruction': 'Hướng dẫn bệnh nhân',
  'Requested Period': 'Thời gian yêu cầu',
  'Cancellation Reason': 'Lý do hủy',

  // Claim
  'Provider': 'Nhà cung cấp',
  'Insurer': 'Bên bảo hiểm',
  'Facility': 'Cơ sở',
  'Item': 'Mục',
  'Total': 'Tổng cộng',
  'Prescription': 'Đơn thuốc',
  'Payee': 'Người nhận thanh toán',
  'Referral': 'Giới thiệu',
  'Procedure': 'Thủ thuật',
  'Related': 'Liên quan',
  'Original Prescription': 'Đơn thuốc gốc',
  'Accident': 'Tai nạn',
  'Billable Period': 'Kỳ thanh toán',
  'Enterer': 'Người nhập',
  'Fundsreserve': 'Dự phòng',

  // ServiceRequest
  'Order Detail': 'Chi tiết đơn',
  'Quantity Quantity': 'Số lượng',
  'Occurrence Date Time': 'Thời điểm thực hiện',
  'Occurrence Period': 'Khoảng thời gian',
  'As Needed Boolean': 'Khi cần',
  'Requisition': 'Yêu cầu',
  'Relevant History': 'Lịch sử liên quan',

  // PlanDefinition
  'Url': 'Đường dẫn',
  'Version': 'Phiên bản',
  'Date': 'Ngày',
  'Publisher': 'Nhà xuất bản',
  'Jurisdiction': 'Phạm vi áp dụng',
  'Purpose': 'Mục đích',
  'Usage': 'Cách sử dụng',
  'Copyright': 'Bản quyền',
  'Approval Date': 'Ngày phê duyệt',
  'Last Review Date': 'Ngày rà soát cuối',
  'Topic': 'Chủ đề',
  'Action': 'Hành động',
  'Experimental': 'Thử nghiệm',

  // PractitionerRole
  'Practitioner': 'Bác sĩ / Nhân viên',
  'Organization': 'Tổ chức',
  'Available Time': 'Thời gian làm việc',
  'Not Available': 'Không có mặt',
  'Availability Exceptions': 'Ngoại lệ lịch trình',
  'Healthcare Service': 'Dịch vụ y tế',

  // Coverage
  'Subscriber': 'Người đăng ký',
  'Subscriber Id': 'Mã người đăng ký',
  'Beneficiary': 'Người hưởng lợi',
  'Dependent': 'Người phụ thuộc',
  'Relationship': 'Mối quan hệ',
  'Payor': 'Bên chi trả',
  'Order': 'Thứ tự',
  'Network': 'Mạng lưới',
  'Cost To Beneficiary': 'Chi phí người hưởng',
  'Subrogation': 'Thay thế quyền lợi',
  'Contract': 'Hợp đồng',
  'Policy Holder': 'Chủ hợp đồng',

  // Bot
  'Runtime Version': 'Phiên bản runtime',
  'Source Code': 'Mã nguồn',
  'Executable Code': 'Mã thực thi',
  'Cron String': 'Lịch chạy (cron)',
  'Streaming Enabled': 'Bật streaming',

  // Common FHIR
  'Extension': 'Mở rộng',
  'Modifier Extension': 'Mở rộng điều chỉnh',
  'Contained': 'Chứa trong',
  'Implicit Rules': 'Quy tắc ngầm',
  'Language': 'Ngôn ngữ',
  'Last Updated': 'Cập nhật lần cuối',
  'Version Id': 'Mã phiên bản',
  'Source': 'Nguồn',
  'Profile': 'Hồ sơ',
  'Tag': 'Nhãn',
  'Coding': 'Mã hóa',
  'Reference': 'Tham chiếu',
  'Line': 'Dòng',
  'City': 'Thành phố',
  'District': 'Quận/Huyện',
  'State': 'Tỉnh/Thành',
  'Postal Code': 'Mã bưu chính',
  'Country': 'Quốc gia',

  // Task
  'Owner': 'Người phụ trách',
  'For': 'Dành cho',
  'Restriction': 'Giới hạn',
  'Input': 'Đầu vào',
  'Output': 'Đầu ra',
  'Execution Period': 'Thời gian thực hiện',
  'Business Status': 'Trạng thái nghiệp vụ',
  'Last Modified': 'Sửa đổi lần cuối',

  // DiagnosticReport
  'Result': 'Kết quả',
  'Conclusion': 'Kết luận',
  'Conclusion Code': 'Mã kết luận',
  'Presented Form': 'Biểu mẫu',
  'Media': 'Hình ảnh',
  'Effective': 'Hiệu lực',
  'Results Interpreter': 'Người phân tích',

  // Questionnaire / QuestionnaireResponse
  'Questionnaire': 'Bộ câu hỏi',
  'Answer': 'Câu trả lời',
  'Initial': 'Giá trị ban đầu',
  'Enable When': 'Điều kiện hiển thị',
  'Enable Behavior': 'Hành vi điều kiện',
  'Required': 'Bắt buộc',
  'Repeats': 'Lặp lại',
  'Read Only': 'Chỉ đọc',
  'Max Length': 'Độ dài tối đa',
  'Answer Option': 'Lựa chọn trả lời',
  'Answer Value Set': 'Bộ giá trị trả lời',

  // AllergyIntolerance
  'Reaction': 'Phản ứng',
  'Criticality': 'Mức nghiêm trọng',
  'Onset': 'Khởi phát',
  'Last Occurrence': 'Lần cuối xảy ra',
  'Manifestation': 'Biểu hiện',
  'Substance': 'Chất gây dị ứng',
  'Exposure Route': 'Đường tiếp xúc',

  // DocumentReference
  'Doc Status': 'Trạng thái tài liệu',
  'Content': 'Nội dung',
  'Context': 'Bối cảnh',
  'Custodian': 'Người quản lý',
  'Relates To': 'Liên quan đến',
  'Security Label': 'Nhãn bảo mật',
  'Attachment': 'Tệp đính kèm',
  'Format': 'Định dạng',

  // Common extras
  'Identifier Value': 'Giá trị mã',
  'Assigner': 'Người cấp',
  'Duration': 'Thời lượng',
  'Frequency': 'Tần suất',
  'Count': 'Số lần',
  'Bounds': 'Giới hạn',
  'Day Of Week': 'Ngày trong tuần',
  'Time Of Day': 'Giờ trong ngày',
  'When': 'Khi nào',
  'Offset': 'Độ lệch',
  'Repeat': 'Lặp lại',
};

// fhirFieldTranslations disabled - FHIR terms kept in English
void _fhirFieldVI;

const capitalizedWords = new Set(['CDS', 'ID', 'IP', 'PKCE', 'JWKS', 'URI', 'URL', 'OMB', 'UDI']);

function capitalizeDisplayWord(word: string): string {
  const upper = word.toUpperCase();
  if (word === upper) {
    return word;
  }
  if (capitalizedWords.has(upper)) {
    return upper;
  }
  return upper.charAt(0) + word.slice(1);
}

/**
 * Returns an element definition by type and property name.
 * @param typeName - The type name.
 * @param propertyName - The property name.
 * @param profileUrl - (optional) The URL of the current resource profile
 * @returns The element definition if found.
 */
export function getElementDefinition(
  typeName: string,
  propertyName: string,
  profileUrl?: string
): InternalSchemaElement | undefined {
  const typeSchema = tryGetDataType(typeName, profileUrl);
  if (!typeSchema) {
    return undefined;
  }
  return getElementDefinitionFromElements(typeSchema.elements, propertyName);
}

/**
 * Returns an element definition from mapping of elements by property name.
 * @param elements  - A mapping of property names to element definitions
 * @param propertyName - The property name of interest
 * @returns The element definition if found.
 */
export function getElementDefinitionFromElements(
  elements: InternalTypeSchema['elements'],
  propertyName: string
): InternalSchemaElement | undefined {
  // Always try to match the exact property name first
  const simpleMatch = elements[propertyName] ?? elements[propertyName + '[x]'];
  if (simpleMatch) {
    return simpleMatch;
  }

  // The propertyName can be a "choice of type" property, such as "value[x]", but in resolved form "valueString".
  // So we need to iterate through all the elements and find the one that matches.
  // Try to split on each capital letter, and see if that matches an element.
  for (let i = 0; i < propertyName.length; i++) {
    const c = propertyName[i];
    if (c >= 'A' && c <= 'Z') {
      const testProperty = propertyName.slice(0, i) + '[x]';
      const element = elements[testProperty];
      if (element) {
        return element;
      }
    }
  }

  // Otherwise, no matches.
  return undefined;
}

/**
 * Returns true if the value is a TypedValue.
 * @param value - The unknown value to check.
 * @returns True if the value is a TypedValue.
 */
export function isTypedValue(value: unknown): value is TypedValue {
  return !!(value && typeof value === 'object' && 'type' in value && 'value' in value);
}

/**
 * Type guard to validate that an object is a FHIR resource
 * @param value - The object to check
 * @param resourceType - Checks that the resource is of the given type
 * @returns True if the input is of type 'object' and contains property 'resourceType'
 */
export function isResource<T extends Resource>(value: unknown, resourceType?: T['resourceType']): value is T {
  if (!value || typeof value !== 'object') {
    return false;
  }
  if (!('resourceType' in value)) {
    return false;
  }
  if (resourceType && value.resourceType !== resourceType) {
    return false;
  }
  return true;
}

/**
 * Type guard to validate that an object is a FHIR reference
 * @param value - The object to check
 * @param resourceType - Checks that the reference is of the given type
 * @returns True if the input is of type 'object' and contains property 'reference'
 */

export function isReference<T extends Resource = Resource>(
  value: unknown,
  resourceType?: T['resourceType']
): value is Reference<T> & { reference: string } {
  // if the value is an object with a reference property and the reference is a string, then it is a reference
  if (value && typeof value === 'object' && 'reference' in value && typeof value.reference === 'string') {
    // if resourceType is provided, check if the reference matches the resource type
    if (resourceType) {
      return value.reference.match(new RegExp(`^${resourceType}(/|\\?)`)) !== null;
    }
    return true;
  }
  return false;
}

/**
 * Global schema singleton.
 */
export const globalSchema: IndexedStructureDefinition = { types: {} };

/**
 * Output the string representation of a value, suitable for use as part of a search query.
 * @param v - The value to format as a string
 * @returns The stringified value
 */
export function stringifyTypedValue(v: TypedValue): string {
  switch (v.type) {
    case PropertyType.uuid:
    case PropertyType.uri:
    case PropertyType.url:
    case PropertyType.string:
    case PropertyType.oid:
    case PropertyType.markdown:
    case PropertyType.id:
    case PropertyType.code:
    case PropertyType.canonical:
    case PropertyType.base64Binary:
    case PropertyType.SystemString:
    case PropertyType.date:
    case PropertyType.dateTime:
    case PropertyType.instant:
      // many types are represented as string primitives
      return v.value as string;
    case PropertyType.Identifier:
      return `${v.value.system ?? ''}|${v.value.value}`;
    case PropertyType.Coding:
      return stringifyCoding(v.value);
    case PropertyType.CodeableConcept:
      return (v.value as CodeableConcept).coding?.map(stringifyCoding).join(',') ?? v.value.text;
    case PropertyType.HumanName:
      if (v.value.text) {
        return v.value.text;
      }
      return formatHumanName(v.value);
    case PropertyType.unsignedInt:
    case PropertyType.positiveInt:
    case PropertyType.integer:
    case PropertyType.decimal:
      return (v.value as number).toString();
    case PropertyType.boolean:
      return v.value ? 'true' : 'false';
    case PropertyType.Extension:
      return v.value.url;
    case PropertyType.ContactPoint:
      return v.value.value;
    case PropertyType.Quantity:
    case PropertyType.Age:
    case PropertyType.Count:
    case PropertyType.Duration:
      return `${v.value.value}|${v.value.system ?? ''}|${v.value.code ?? v.value.unit ?? ''}`;
    case PropertyType.Reference:
      return v.value.reference;
    default:
      if (isResourceWithId(v.value)) {
        return getReferenceString(v.value);
      }
      return JSON.stringify(v);
  }
}

function stringifyCoding(coding: Coding | undefined): string {
  if (!coding) {
    return '';
  }
  return `${coding.system ?? ''}|${coding.code}`;
}
