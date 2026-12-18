// Chinese navigation and search terms. Runtime support lives only in memberCapability().
export const topics = {
  '运行与设备': {
    ProtocolContext: '协议上下文', RobotContext: '主机与运动轴', InstrumentContext: '移液器',
    Task: '后台任务', GroupedSteps: '步骤分组', HardwareManager: '硬件管理器',
    ProtocolEngineCoreRequiredError: '执行核心错误',
  },
  '空间与耗材': {
    Deck: '甲板', Labware: '耗材', Well: '孔位', CalibrationPosition: '校准位置',
    PointTarget: '点目标', WellTarget: '孔目标', OffDeckType: '甲板外位置',
    TrashBin: '收集桶', WasteChute: '废料槽', DisposalOffset: '废弃位置偏移', DisposalTarget: '废弃目标',
  },
  '硬件模块': {
    ModuleContext: '模块基类', AbsorbanceReaderContext: '吸光度读板仪', FlexStackerContext: '堆栈模块',
    HeaterShakerContext: '加热振荡模块', MagneticBlockContext: '磁力块', MagneticModuleContext: '磁力模块',
    TemperatureModuleContext: '温控模块', ThermocyclerContext: '热循环仪', VacuumModuleContext: '真空模块',
  },
  '参数与文件': {
    ParameterContext: '参数定义', Parameters: '运行参数', CSVContext: 'CSV 输出', CSVParameter: 'CSV 参数',
  },
  '液体与配置': {
    Liquid: '液体标识', LiquidClass: '液体类别', LiquidHandlingPropertyByVolume: '分体积属性',
    TransferInfo: '转移信息', TransferProperties: '转移属性', Clearances: '间隙',
    AspirateProperties: '吸取属性', BlowoutProperties: '吹出属性', DelayProperties: '延时属性',
    MixProperties: '混合属性', MultiDispenseProperties: '多次分配属性', SingleDispenseProperties: '单次分配属性',
    RetractAspirate: '吸取后退回', RetractDispense: '分配后退回', Submerge: '浸入',
    TipPosition: '吸头位置', TouchTipProperties: '触壁属性',
  },
}
export const labels = {
  kind: { property: '属性', setter: '写入', method: '方法', field: '字段' },
  status: { subset: '部分支持', unimplemented: '未实现', 'not-applicable': '不适用', 'outside-version': '版本受限', field: '仅类型' },
  owner: { protocol: '协议', session: '运行会话', spatial: '空间', motion: '机械运动', hardware: '硬件', command: '命令', task: '任务' },
  execution: { state: '状态变更', control: '会话控制', query: '查询', motion: '机械动作', background: '后台执行',
    binding: '对象绑定', wait: '等待', manual: '手动确认', composite: '组合调用' },
  result: { assignable: '类型可赋值', mismatch: '签名有差异' },
}
const terms = Object.fromEntries(`
__getitem__ 按键取值
__iter__ 遍历
__len__ 元素数量
active_channels 启用的通道数
add_bool 增加布尔参数
add_csv_file 增加文件参数
add_float 增加小数参数
add_int 增加整数参数
add_str 增加文本参数
air_gap 空气间隔
air_gap_by_volume 各体积的空气间隔
api_version 协议接口版本
area_name 区域名称
as_dict 转为字典
as_list_of_tuples 转为元组列表
as_shared_data_model 转为共享数据模型
aspirate 吸取
aspirate_position 吸取位置
await_temperature 等待温控完成
axis_coordinates_for 轴坐标
block_target_temperature 模块目标温度
block_temperature 模块温度
block_temperature_status 模块温控状态
blow_out 吹出
blowout 吹出属性
blowout_position 吹出位置
bottom 底部位置
build_axis_map 生成轴映射
bundled_data 随附数据
calibrate 校准
calibrated_offset 校准偏移
calibration_positions 校准点列表
capture_image 采集图像
center 中心位置
channels 通道数
child 子对象
cleanup 清理协议上下文
clear_commands 清空命令记录
clear_values 清空记录
close_gripper_jaw 闭合夹爪
close_labware_latch 关闭耗材锁扣
close_lid 关盖
close_vent 关闭通气阀
columns 按列分组
columns_by_index 列索引
columns_by_name 列名索引
commands 命令记录
comment 添加注释
conditioning_by_volume 各体积的预处理属性
configure_for_volume 容量配置
configure_nozzle_layout 喷嘴布局
consolidate 汇集
consolidate_with_liquid_class 按液体类别汇集
contents 文件内容
create 创建类别
create_and_start_step_group 开始步骤组
create_csv 创建表格
create_from 派生类别
create_timer 创建计时任务
created_at 创建时间
current_cycle_index 当前循环索引
current_liquid_height 当前液面高度
current_liquid_volume 当前液体体积
current_speed 当前转速
current_step_index 当前步骤索引
current_temperature 当前温度
current_tip_source_well 当前吸头来源孔
current_volume 当前体积
deactivate 停用模块
deactivate_block 停用模块温控
deactivate_heater 停用加热
deactivate_lid 停用盖温控
deactivate_shaker 停用振荡
deck 甲板视图
default_speed 默认运动速度
define_liquid 定义液体标识
define_liquid_class 定义液体类别
delay 延时
delete_for_volume 移除指定体积条目
depth 孔深
detect_liquid_presence 液体检测
diameter 直径
disengage 解除吸附
dispense 分配
dispense_position 分配位置
display_name 显示名称
disposal_by_volume 各体积的废弃属性
distribute 分发
distribute_with_liquid_class 按液体类别分发
done 是否结束
door_closed 前窗是否关闭
drop_tip 退吸头
duration 持续时间
dynamic_mix 动态混合
empty 清空堆栈
enabled 是否启用
end_group 结束步骤组
end_position 终点
engage 吸附
estimate_liquid_height_after_pipetting 预计液面高度
execute_profile 执行程序段
export_parameters_for_analysis 导出分析用参数
export_parameters_for_protocol 导出协议用参数
file 文件
file_opened 文件是否打开
fill 填充堆栈
fill_items 按条目填充堆栈
finished_at 结束时间
fixed_trash 固定废弃位置
flow_rate 流量
from_center_cartesian 从中心算坐标
geometry 几何定义
get_all 所有参数
get_current_storable_labware 当前可存数量
get_current_storable_labware_from_list 列表当前可存数量
get_for 查询匹配属性
get_for_volume 查询指定体积
get_liquid_class 查找液体类别
get_max_storable_labware 最大可存数量
get_max_storable_labware_from_list 列表最大可存数量
get_minimum_liquid_sense_height 最低感应高度
get_slot_center 甲板位中心
get_slot_definition 甲板位定义
get_stored_labware 已存耗材
group_steps 步骤分组
hardware 硬件信息
has_tip 是否有吸头
has_tracked_liquid 是否跟踪液体
height 高度
height_from_volume 根据体积查询高度
highest_z 最高点
hold_time 保持时长
home 归位
home_plunger 柱塞归位
hw_pipette 移液器硬件信息
initialize 初始化
initialize_csv_files 初始化表格文件
is_adapter 是否为适配器
is_lid_on 盖子是否在位
is_simulating 是否在模拟器中
is_tiprack 是否为吸头架
labware 已装耗材
labware_latch_status 耗材锁扣状态
left_of 左邻位
length 长度
lid_position 盖子位置
lid_target_temperature 盖子目标温度
lid_temperature 盖子温度
lid_temperature_status 盖子温控状态
liquid_presence_detection 液体检测开关
load_adapter 加载适配器
load_adapter_from_definition 按定义加载适配器
load_adapter_to_dock 加载到停靠位
load_empty 初始化为空
load_instrument 加载移液器
load_labware 加载耗材
load_labware_by_name 按名称加载耗材
load_labware_from_definition 按定义加载耗材
load_labware_object 加载耗材对象
load_lid_stack 加载盖子堆
load_liquid 登记液体
load_liquid_by_well 按孔登记液体
load_module 加载模块
load_name 加载标识
load_trash_bin 加载收集桶
load_waste_chute 加载废料槽
loaded_instruments 已加载移液器
loaded_labwares 已加载耗材
loaded_modules 已加载模块
location 位置
location_cache 位置缓存
magdeck_engage_height 磁力模块高度
manifold_dock 歧管停靠位
max_gauge_pressure_mbar 表压上限
max_speeds 速度上限
max_volume 最大体积
measure_liquid_height 测量液面高度
meniscus 液面位置
min_gauge_pressure_mbar 表压下限
min_volume 最小体积
mix 混合
mm_from_edge 相对边缘距离
model 型号
mount 安装侧
move_axes_relative 轴相对移动
move_axes_to 轴绝对移动
move_labware 移动耗材
move_lid 移动盖子
move_to 移动到目标
move_to_dock 移至停靠位
multi_dispense 多次分配
name 名称
next_tip 下一枚吸头
offset 偏移量
open_gripper_jaw 张开夹爪
open_labware_latch 打开耗材锁扣
open_lid 开盖
open_vent 打开通气阀
parameters 耗材参数
params 运行参数
parent 父对象
parse_as_csv 解析表格
pause 暂停
pick_up_tip 取吸头
plunger_coordinates_for_named_position 命名位置对应的柱塞坐标
plunger_coordinates_for_volume 体积对应的柱塞坐标
position_for 甲板位位置
position_reference 位置参考系
pre_wet 预处理
prepare_to_aspirate 吸取准备
previous_tip 上一枚吸头
push_out_by_volume 各体积的推出属性
quirks 特殊属性
rail_lights_on 舱内照明开关状态
ramp_rate 变温速率
read 读取结果
repetitions 重复次数
require_liquid_presence 检查液体存在
reset 重置耗材
reset_tipracks 重置吸头架记录
reset_values 恢复默认值
resin_tip_dispense 树脂吸头分配
resin_tip_seal 树脂吸头密封
resin_tip_unseal 树脂吸头解除密封
resume 恢复运行
retract 退回属性
retrieve 取出耗材
return_height 归还高度
return_tip 归还吸头
return_tips 归还吸头组
right_of 右邻位
robot 机器人上下文
rows 按行分组
rows_by_index 行索引
rows_by_name 行名索引
separate_calibration 独立校准
serial_number 序列号
set_and_wait_for_shake_speed 设置并等待振荡转速
set_and_wait_for_temperature 设置并等待温度
set_block_temperature 设置模块温度
set_calibration 设置校准
set_empty 标记为空
set_for_all_volumes 设置全部体积
set_for_volume 设置指定体积
set_lid_temperature 设置盖子温度
set_offset 设置偏移
set_parameters 设置参数
set_rail_lights 切换舱内照明
set_shake_speed 设置振荡转速
set_stored_labware 设置已存耗材
set_stored_labware_items 设置已存条目
set_target_temperature 设置目标温度
set_temperature 设置温度
slots 所有甲板位
speed 速度
speed_status 转速状态
start_execute_profile 启动后台程序段
start_position 起点
start_set_block_temperature 启动模块温控
start_set_lid_temperature 启动盖子温控
start_set_temperature 启动温控
start_set_vacuum_power 启动真空功率控制
start_set_vacuum_pressure 启动真空压力控制
started 是否已开始
starting_tip 起始吸头
status 状态
stop_vacuum_pump 停止真空泵
store 存入耗材
target 目标温度
target_speed 目标转速
target_temperature 目标温度
temperature 温度
temperature_status 温控状态
tip_length 吸头长度
tip_racks 吸头架列表
top 顶部位置
total_cycle_count 总循环数
total_step_count 总步骤数
touch_tip 触壁
transfer 转移
transfer_with_liquid_class 按液体类别转移
trash_container 废弃容器
type 类型
update_for 更新匹配属性
uri 耗材定义标识
use_tips 标记吸头使用
volume 体积
volume_from_height 根据高度查询体积
wait_for_tasks 等待后台任务
wait_for_temperature 等待温度
well 查找孔
well_bottom_clearance 孔底间隙
well_name 孔名
wells 孔位列表
wells_by_index 孔位索引
wells_by_name 孔名索引
width 宽度
write_row 写入行
z_offset 垂直偏移
`.trim().split('\n').map(line => line.split(' ')))

export function describe(name) {
  return terms[name.replace(/\.setter$/, '')]
}

// Observable differences from the upstream interface. Share the wording with
// the in-repository member index and the offline reference.
export function scopeFor(id, name) {
  const key = id + '.' + name
  if (key === 'ProtocolContext.deck')
    return '只显示已经绑定到当前上下文的对象。查看整机实际装配请读取 flex.deck。'
  if (key === 'ProtocolContext.load_module')
    return '绑定准备阶段已经安装的模块。具名调用返回 Promise，暂不支持 configuration。'
  if (key === 'ProtocolContext.load_instrument')
    return '绑定已装工具。两侧型号相同时需指定 mount，装配策略由运行准备阶段决定。'
  if (key === 'ProtocolContext.move_labware')
    return '具名调用须显式指定 use_gripper 为 true。仅接受当前上下文绑定的对象，暂不支持人工转移及自定义拾放偏移。'
  if (name.endsWith('_from_definition') || name === 'load_lid_stack')
    return '校验并绑定现有装配。无法从任意定义生成新网格或新增盖层。'
  if (key === 'ProtocolContext.capture_image')
    return '截取应用三维视图，不访问摄像头。PNG 数据在当前上下文的 captured_images 中按文件名读取。无画布时报告 CameraUnavailable。'
  if (key === 'ProtocolContext.bundled_data')
    return '当前没有外部文件包，返回空的只读记录。'
  if (key === 'ProtocolContext.create_csv')
    return '在当前上下文内创建虚拟文件。同一上下文内文件名不能重复。'
  if (key === 'ProtocolContext.group_steps')
    return 'await 取得同步迭代器，进入循环体时开始分组，退出时结束。内层分组必须先结束。'
  if (key === 'ProtocolContext.cleanup')
    return '停止上下文的命令日志记录。不会停止正在执行的会话。'
  if (key === 'ProtocolContext.clear_commands')
    return '清空当前上下文的命令日志并恢复记录。会话历史单独保存。'
  if (key === 'AbsorbanceReaderContext.is_lid_on')
    return '作为方法调用 is_lid_on()。状态快照中的 state.is_lid_on 仍是布尔值。'
  if (id === 'RobotContext' && name.startsWith('move_axes_'))
    return '仅开放滑台已抬起、且通过路径检查的 XY 平面移动。其他轴动作不在本接口的开放范围内。'
  if (key === 'RobotContext.close_gripper_jaw')
    return '仅模拟夹爪外观和设备状态，暂不接受自定义夹持力。'
  if (id === 'FlexStackerContext' && name.endsWith('_from_list'))
    return '只支持由相同类型的独立对象组成的列表。按可用高度核对容量，内部料仓未配置。'
  if (key === 'FlexStackerContext.get_stored_labware')
    return '仅反映内部料仓。当前存档未配置内部料仓，托盘上的对象不计入库存。'
  if (id === 'ThermocyclerContext' && /profile|set_block_temperature/.test(name))
    return '仅更新虚拟时间、目标和显示状态。暂不支持自定义变温速度及热负载参数。'
  if ((id === 'InstrumentContext' && /liquid_presence|current_volume/.test(name)) || key === 'Well.current_liquid_volume')
    return '基于虚拟标记和计数器，不提供传感器读数或液面效果。'
}
